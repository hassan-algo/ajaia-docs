import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import express, { type Request, type Response, type NextFunction, type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { sanitizeDocHtml, importFileToHtml, IMPORT_TYPES, MAX_IMPORT_BYTES } from './content.ts';
import type { Db } from './db.ts';
import { EXPORT_FORMATS, exportFilename, toMarkdown, toHtml, toDocx } from './export.ts';

export const LIMITS = { titleMax: 120, contentMaxBytes: 1_000_000 };
const COOKIE = 'ajaia_session';

// ---------- small helpers ----------
class HttpError extends Error {
  readonly status: number;
  readonly extra: Record<string, unknown> | undefined;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const PRESENCE_WINDOW_MS = 30_000;

function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => i.message).join('; '));
  return r.data;
}

const titleSchema = z
  .string({ error: 'Title must be text' })
  .trim()
  .min(1, 'Title cannot be empty')
  .max(LIMITS.titleMax, `Title must be at most ${LIMITS.titleMax} characters`);
const contentSchema = z
  .string({ error: 'Content must be text' })
  .refine((s) => Buffer.byteLength(s, 'utf8') <= LIMITS.contentMaxBytes, 'Document is too large (max 1 MB)');
const idSchema = z.coerce
  .number({ error: 'Invalid id' })
  .int('Invalid id')
  .positive('Invalid id')
  .max(2147483647, 'Invalid id');

const schemas = {
  login: z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email') }),
  createDoc: z.object({ title: titleSchema.optional(), content: contentSchema.optional() }).strict(),
  updateDoc: z
    .object({
      title: titleSchema.optional(),
      content: contentSchema.optional(),
      // The version the edit was based on. When given, a newer saved version means a conflict (409).
      baseVersion: z.number({ error: 'baseVersion must be a number' }).int().positive().optional(),
    })
    .strict()
    .refine((o) => o.title !== undefined || o.content !== undefined, 'Nothing to update'),
  share: z
    .object({
      email: z.string().trim().toLowerCase().email('Enter a valid email'),
      role: z.enum(['edit', 'view'], { error: 'Role must be edit or view' }).default('edit'),
    })
    .strict(),
};

// Request bodies, typed from the same schemas that validate them.
export type LoginBody = z.infer<typeof schemas.login>;
export type CreateDocBody = z.infer<typeof schemas.createDoc>;
export type UpdateDocBody = z.infer<typeof schemas.updateDoc>;
export type ShareBody = z.infer<typeof schemas.share>;

export type Role = 'owner' | 'edit' | 'view';
export interface User {
  id: number;
  email: string;
  name: string;
}
interface DocRow {
  id: number;
  title: string;
  content: string;
  owner_id: number;
  created_at: Date;
  updated_at: Date;
  owner_email: string;
  owner_name: string;
  version: number;
  updated_by_email: string | null;
  updated_by_name: string | null;
}
interface ShareRow {
  user_id: number;
  email: string;
  name: string;
  role: Role;
}

// requireUser sets req.user; handlers read it through currentUser().
declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
  }
  interface Locals {
    requestId: string;
  }
}
function currentUser(req: Request): User {
  if (!req.user) throw new HttpError(401, 'Please sign in');
  return req.user;
}

// Signed session cookie (HMAC-SHA256). Mock login: the cookie names a seeded user.
function sign(value: string, secret: string): string {
  const mac = crypto.createHmac('sha256', secret).update(value).digest('base64url');
  return `${value}.${mac}`;
}
function unsign(signed: string | null, secret: string): string | null {
  if (!signed) return null;
  const i = signed.lastIndexOf('.');
  if (i < 0) return null;
  const value = signed.slice(0, i);
  const expected = Buffer.from(sign(value, secret));
  const given = Buffer.from(signed);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  return value;
}
function snippetOf(html: string | null): string {
  const text = String(html || '')
    .replace(/<(br|\/p|\/h[1-6]|\/li)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

// ---------- app ----------
export interface AppOptions {
  db: Db;
  sessionSecret: string;
  isProd?: boolean;
  staticDir?: string | null;
  rateLimitPerMin?: number;
  loginLimitPerMin?: number;
}

export function createApp({
  db,
  sessionSecret,
  isProd = false,
  staticDir = null,
  rateLimitPerMin = 300,
  loginLimitPerMin = 30,
}: AppOptions) {
  if (!sessionSecret) throw new Error('SESSION_SECRET is required');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  // Every response carries an id; error bodies repeat it so the UI can show it and logs can be matched.
  app.use((_req, res, next) => {
    res.locals.requestId = crypto.randomUUID();
    res.setHeader('x-request-id', res.locals.requestId);
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.get('/healthz', async (_req, res) => {
    await db.query('SELECT 1');
    res.json({ ok: true });
  });

  const api = express.Router();
  const limiterOpts = {
    windowMs: 60_000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req: Request, res: Response) => {
      res
        .status(429)
        .json({ error: 'Too many requests. Please wait a minute and try again.', requestId: res.locals.requestId });
    },
  } as const;
  api.use(rateLimit({ ...limiterOpts, limit: rateLimitPerMin }));
  const loginLimiter = rateLimit({ ...limiterOpts, limit: loginLimitPerMin });

  // --- auth ---
  const cookieOpts = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isProd,
    path: '/',
    maxAge: 7 * 24 * 3600 * 1000,
  };

  api.post('/login', loginLimiter, async (req, res) => {
    const { email }: LoginBody = parse(schemas.login, req.body);
    const user = (await db.query<User>('SELECT id, email, name FROM users WHERE email = $1', [email])).rows[0];
    if (!user) throw new HttpError(404, 'No demo account with that email');
    res.cookie(COOKIE, sign(String(user.id), sessionSecret), cookieOpts);
    res.json({ user });
  });

  api.post('/logout', (_req, res) => {
    res.clearCookie(COOKIE, { ...cookieOpts, maxAge: undefined });
    res.json({ ok: true });
  });

  // Seeded accounts for the login screen (demo only: no passwords exist).
  api.get('/demo-users', async (_req, res) => {
    const { rows } = await db.query<Pick<User, 'email' | 'name'>>('SELECT email, name FROM users ORDER BY id');
    res.json({ users: rows });
  });

  async function requireUser(req: Request, _res: unknown, next: NextFunction): Promise<void> {
    const id = unsign(readCookie(req, COOKIE), sessionSecret);
    if (!id) throw new HttpError(401, 'Please sign in');
    const user = (await db.query<User>('SELECT id, email, name FROM users WHERE id = $1', [Number(id)])).rows[0];
    if (!user) throw new HttpError(401, 'Please sign in');
    req.user = user;
    next();
  }

  api.get('/me', requireUser, (req, res) => {
    res.json({ user: currentUser(req) });
  });

  // --- access control: every document route goes through here ---
  async function loadDocFor(
    user: User,
    rawId: unknown,
    need: 'read' | 'edit' | 'owner',
  ): Promise<{ doc: DocRow; role: Role }> {
    const id = parse(idSchema, rawId);
    const doc = (
      await db.query<DocRow>(
        `SELECT d.id, d.title, d.content, d.owner_id, d.created_at, d.updated_at, d.version,
                u.email AS owner_email, u.name AS owner_name, ub.email AS updated_by_email, ub.name AS updated_by_name
         FROM documents d JOIN users u ON u.id = d.owner_id LEFT JOIN users ub ON ub.id = d.updated_by
         WHERE d.id = $1`,
        [id],
      )
    ).rows[0];
    if (!doc) throw new HttpError(404, 'Document not found');
    let role: Role | null = null;
    if (doc.owner_id === user.id) role = 'owner';
    else {
      const share = (
        await db.query<{ role: Role }>('SELECT role FROM shares WHERE document_id = $1 AND user_id = $2', [id, user.id])
      ).rows[0];
      if (share) role = share.role;
    }
    if (!role) throw new HttpError(403, 'You do not have access to this document');
    if (need === 'edit' && role === 'view') throw new HttpError(403, 'You have view-only access to this document');
    if (need === 'owner' && role !== 'owner') throw new HttpError(403, 'Only the owner can do this');
    return { doc, role };
  }

  async function sharesOf(docId: number): Promise<ShareRow[]> {
    const { rows } = await db.query<ShareRow>(
      `SELECT u.id AS user_id, u.email, u.name, s.role FROM shares s JOIN users u ON u.id = s.user_id
       WHERE s.document_id = $1 ORDER BY u.email`,
      [docId],
    );
    return rows;
  }

  function present(doc: DocRow, role: Role, shares: ShareRow[] | null) {
    return {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      owner: { email: doc.owner_email, name: doc.owner_name },
      role,
      createdAt: doc.created_at,
      ...versionOf(doc),
      ...(shares ? { shares } : {}),
    };
  }

  function versionOf(doc: DocRow) {
    return {
      version: doc.version,
      updatedAt: doc.updated_at,
      updatedBy: doc.updated_by_email ? { name: doc.updated_by_name, email: doc.updated_by_email } : null,
    };
  }

  // --- documents ---
  api.get('/documents', requireUser, async (req, res) => {
    // Optional search: ?q= is a case-insensitive literal substring match on title or text
    // (parameterised strpos, so % and _ have no special meaning), max 50 per list.
    const user = currentUser(req);
    const q = parse(z.string().trim().max(100, 'Search is too long').optional(), req.query.q || undefined);
    const pattern = q ? q.toLowerCase() : null;
    const owned = (
      await db.query<Pick<DocRow, 'id' | 'title' | 'content' | 'updated_at'>>(
        `SELECT id, title, content, updated_at FROM documents WHERE owner_id = $1
         ${pattern ? 'AND (strpos(lower(title), $2) > 0 OR strpos(lower(content), $2) > 0)' : ''}
         ORDER BY updated_at DESC LIMIT 50`,
        pattern ? [user.id, pattern] : [user.id],
      )
    ).rows;
    const shared = (
      await db.query<Omit<DocRow, 'owner_id' | 'created_at'> & { role: Role }>(
        `SELECT d.id, d.title, d.content, d.updated_at, s.role, u.email AS owner_email, u.name AS owner_name
         FROM shares s JOIN documents d ON d.id = s.document_id JOIN users u ON u.id = d.owner_id
         WHERE s.user_id = $1
         ${pattern ? 'AND (strpos(lower(d.title), $2) > 0 OR strpos(lower(d.content), $2) > 0)' : ''}
         ORDER BY d.updated_at DESC LIMIT 50`,
        pattern ? [user.id, pattern] : [user.id],
      )
    ).rows;
    const shareRows = owned.length
      ? (
          await db.query<{ document_id: number; name: string; email: string; role: Role }>(
            `SELECT s.document_id, u.name, u.email, s.role FROM shares s JOIN users u ON u.id = s.user_id
             JOIN documents d ON d.id = s.document_id WHERE d.owner_id = $1 ORDER BY u.email`,
            [user.id],
          )
        ).rows
      : [];
    const sharedWith = (docId: number) =>
      shareRows.filter((s) => s.document_id === docId).map(({ name, email, role }) => ({ name, email, role }));
    res.json({
      owned: owned.map((d) => ({
        id: d.id,
        title: d.title,
        updatedAt: d.updated_at,
        snippet: snippetOf(d.content),
        ownerName: user.name,
        sharedWith: sharedWith(d.id),
      })),
      shared: shared.map((d) => ({
        id: d.id,
        title: d.title,
        updatedAt: d.updated_at,
        role: d.role,
        owner: d.owner_email,
        ownerName: d.owner_name,
        snippet: snippetOf(d.content),
      })),
    });
  });

  api.post('/documents', requireUser, async (req, res) => {
    const user = currentUser(req);
    const body: CreateDocBody = parse(schemas.createDoc, req.body ?? {});
    const title = body.title ?? 'Untitled document';
    const content = sanitizeDocHtml(body.content ?? '');
    const doc = (
      await db.query<{ id: number }>(
        'INSERT INTO documents (owner_id, title, content) VALUES ($1, $2, $3) RETURNING id',
        [user.id, title, content],
      )
    ).rows[0];
    const { doc: full } = await loadDocFor(user, doc.id, 'owner');
    res.status(201).json({ document: present(full, 'owner', []) });
  });

  api.get('/documents/:id', requireUser, async (req, res) => {
    const { doc, role } = await loadDocFor(currentUser(req), req.params.id, 'read');
    res.json({ document: present(doc, role, role === 'owner' ? await sharesOf(doc.id) : null) });
  });

  api.patch('/documents/:id', requireUser, async (req, res) => {
    const user = currentUser(req);
    const { doc } = await loadDocFor(user, req.params.id, 'edit');
    const body: UpdateDocBody = parse(schemas.updateDoc, req.body ?? {});
    const title = body.title ?? doc.title;
    const content = body.content !== undefined ? sanitizeDocHtml(body.content) : doc.content;
    // Optimistic concurrency: the WHERE on version makes check-and-write one atomic statement,
    // so two saves based on the same version cannot both succeed.
    const base = body.baseVersion;
    const row = (
      await db.query<{ updated_at: Date; version: number }>(
        `UPDATE documents SET title = $1, content = $2, updated_at = NOW(), version = version + 1, updated_by = $4
         WHERE id = $3 ${base !== undefined ? 'AND version = $5' : ''} RETURNING updated_at, version`,
        base !== undefined ? [title, content, doc.id, user.id, base] : [title, content, doc.id, user.id],
      )
    ).rows[0];
    if (!row) {
      const { doc: latest } = await loadDocFor(user, doc.id, 'read');
      throw new HttpError(409, 'Someone else saved this document while you were editing', {
        latest: { title: latest.title, content: latest.content, ...versionOf(latest) },
      });
    }
    res.json({ ok: true, updatedAt: row.updated_at, title, version: row.version });
  });

  // Cheap poll: has anyone saved since my version?
  api.get('/documents/:id/version', requireUser, async (req, res) => {
    const { doc } = await loadDocFor(currentUser(req), req.params.id, 'read');
    res.json(versionOf(doc));
  });

  // Presence heartbeat: marks me as having the document open and returns the others seen recently,
  // plus the current version so one call per tick serves both presence and change polling.
  api.post('/documents/:id/presence', requireUser, async (req, res) => {
    const user = currentUser(req);
    const { doc } = await loadDocFor(user, req.params.id, 'read');
    await db.query(
      `INSERT INTO doc_presence (document_id, user_id, last_seen) VALUES ($1, $2, NOW())
       ON CONFLICT (document_id, user_id) DO UPDATE SET last_seen = NOW()`,
      [doc.id, user.id],
    );
    const { rows } = await db.query<{ name: string; email: string }>(
      `SELECT u.name, u.email FROM doc_presence p JOIN users u ON u.id = p.user_id
       WHERE p.document_id = $1 AND p.user_id <> $2 AND p.last_seen > $3 ORDER BY u.name`,
      [doc.id, user.id, new Date(Date.now() - PRESENCE_WINDOW_MS)],
    );
    res.json({ editors: rows, ...versionOf(doc) });
  });

  // Leaving the document: drop my presence at once instead of waiting for it to expire.
  api.delete('/documents/:id/presence', requireUser, async (req, res) => {
    const user = currentUser(req);
    const { doc } = await loadDocFor(user, req.params.id, 'read');
    await db.query('DELETE FROM doc_presence WHERE document_id = $1 AND user_id = $2', [doc.id, user.id]);
    res.json({ ok: true });
  });

  // Download: same read check as opening the document.
  api.get('/documents/:id/export', requireUser, async (req, res) => {
    const { doc } = await loadDocFor(currentUser(req), req.params.id, 'read');
    const format = parse(
      z.enum(['md', 'html', 'docx'], { error: 'Format must be md, html or docx' }),
      req.query.format ?? 'md',
    );
    const { ext, type } = EXPORT_FORMATS[format];
    const body =
      format === 'md'
        ? toMarkdown(doc.title, doc.content)
        : format === 'html'
          ? toHtml(doc.title, doc.content)
          : await toDocx(doc.title, doc.content);
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', `attachment; filename="${exportFilename(doc.title, ext)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(body);
  });

  // Owner only. Shares and presence go with the document. The client waits ~5 s (Undo) before calling this.
  api.delete('/documents/:id', requireUser, async (req, res) => {
    const { doc } = await loadDocFor(currentUser(req), req.params.id, 'owner');
    await db.query('DELETE FROM shares WHERE document_id = $1', [doc.id]);
    await db.query('DELETE FROM doc_presence WHERE document_id = $1', [doc.id]);
    await db.query('DELETE FROM documents WHERE id = $1', [doc.id]);
    res.json({ ok: true });
  });

  // --- sharing (owner only) ---
  api.post('/documents/:id/shares', requireUser, async (req, res) => {
    const { doc } = await loadDocFor(currentUser(req), req.params.id, 'owner');
    const { email, role }: ShareBody = parse(schemas.share, req.body ?? {});
    const target = (await db.query<{ id: number }>('SELECT id FROM users WHERE email = $1', [email])).rows[0];
    if (!target) throw new HttpError(404, `No user with email ${email}`);
    if (target.id === doc.owner_id) throw new HttpError(400, 'You already own this document');
    await db.query(
      `INSERT INTO shares (document_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (document_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [doc.id, target.id, role],
    );
    res.status(201).json({ shares: await sharesOf(doc.id) });
  });

  // A shared user removes the document from their own list (drops their own share; the document stays).
  api.delete('/documents/:id/shares/me', requireUser, async (req, res) => {
    const user = currentUser(req);
    const { doc, role } = await loadDocFor(user, req.params.id, 'read');
    if (role === 'owner') throw new HttpError(400, 'You own this document. Delete it instead.');
    await db.query('DELETE FROM shares WHERE document_id = $1 AND user_id = $2', [doc.id, user.id]);
    await db.query('DELETE FROM doc_presence WHERE document_id = $1 AND user_id = $2', [doc.id, user.id]);
    res.json({ ok: true });
  });

  api.delete('/documents/:id/shares/:userId', requireUser, async (req, res) => {
    const { doc } = await loadDocFor(currentUser(req), req.params.id, 'owner');
    const userId = parse(idSchema, req.params.userId);
    await db.query('DELETE FROM shares WHERE document_id = $1 AND user_id = $2', [doc.id, userId]);
    res.json({ shares: await sharesOf(doc.id) });
  });

  // --- import a file into a NEW document ---
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } });
  api.post(
    '/import',
    requireUser,
    (req, res, next) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE')
          return next(new HttpError(413, 'File is too large (max 1 MB)'));
        if (err) return next(new HttpError(400, 'Upload failed'));
        next();
      });
    },
    async (req, res) => {
      const user = currentUser(req);
      if (!req.file) throw new HttpError(400, 'Choose a file to import');
      const ext = path.extname(req.file.originalname || '').toLowerCase();
      if (!IMPORT_TYPES.includes(ext)) {
        throw new HttpError(415, `Unsupported file type "${ext || 'none'}". Supported: ${IMPORT_TYPES.join(', ')}`);
      }
      let html: string;
      try {
        html = await importFileToHtml(ext, req.file.buffer);
      } catch {
        throw new HttpError(422, 'Could not read that file. Is it a valid ' + ext + ' file?');
      }
      const base = path.basename(req.file.originalname, ext).trim().slice(0, LIMITS.titleMax) || 'Imported document';
      const doc = (
        await db.query<{ id: number }>(
          'INSERT INTO documents (owner_id, title, content) VALUES ($1, $2, $3) RETURNING id',
          [user.id, base, sanitizeDocHtml(html)],
        )
      ).rows[0];
      const { doc: full } = await loadDocFor(user, doc.id, 'owner');
      res.status(201).json({ document: present(full, 'owner', []) });
    },
  );

  api.use((_req, _res, next) => next(new HttpError(404, 'Not found')));
  app.use('/api', api);

  // --- static frontend (production build) ---
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile('index.html', { root: staticDir }));
  }

  // --- errors: JSON {error, requestId}; never a stack trace to clients ---
  const onError: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
    const { requestId } = res.locals;
    // body-parser marks its errors with a `type`
    const type = typeof err === 'object' && err !== null && 'type' in err ? err.type : undefined;
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'Request is too large', requestId });
      return;
    }
    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON body', requestId });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, requestId, ...err.extra });
      return;
    }
    console.error(`[${requestId}]`, err);
    res.status(500).json({ error: 'Something went wrong', requestId });
  };
  app.use(onError);

  return app;
}
