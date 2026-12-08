# Architecture

```
 Browser (React 19 + TipTap 3, Vite build)
   │  hash routes: #/ (lists)  #/doc/:id (editor)
   │  fetch /api/* with an httpOnly session cookie
   ▼
 Express 5 app (server/app.js)  ── one codebase, two entry points:
   │    api/index.js     → Vercel serverless function (production)
   │    server/index.js  → long-running Node server (local / any host)
   │  helmet CSP · rate limit · zod validation · sanitize-html · multer (memory, 1 MB)
   │  loadDocFor(user, id, need)  ← the single access-control gate
   ▼
 Postgres (Neon free tier in production, pg-mem in tests)
   users(id, email, name)
   documents(id, owner_id → users, title, content HTML, created_at, updated_at)
   shares(document_id → documents ON DELETE CASCADE, user_id → users, role 'edit'|'view')
```

## What I prioritised, and why

1. **A complete, reliable core loop:** create, edit, autosave, reload. This is what a reviewer tries first. Autosave is debounced, shows its status, retries after an error, and warns before you leave with unsaved changes.
2. **Sharing that is actually enforced:** every document route goes through one function that resolves the user's role (owner, edit, view, or none). That makes the rules easy to read and to test. The "403 for non-shared user, 200 for shared user" path is covered at both the API and the browser level.
3. **Persistence that survives redeploys:** a managed Postgres, not SQLite on an ephemeral disk. Schema setup is idempotent (`CREATE TABLE IF NOT EXISTS`, seed `ON CONFLICT DO NOTHING`), so it is safe on every boot or cold start and never touches existing data.
4. **Security basics done properly** rather than many half-features (see the README's Security section).

## Key decisions

- **HTML as the storage format** (not ProseMirror JSON). Imports (Markdown via `marked`, .docx via `mammoth`, .txt) all produce HTML naturally, TipTap loads HTML directly, and server-side sanitising is simple with an allowlist. The cost is a less structured format, which matters only for future features like diffing.
- **One deployable service.** The frontend and API share one origin, so there is no CORS and the cookie can be SameSite=Lax.
- **pg-mem for tests.** The API tests run real SQL against an in-memory Postgres emulator, so `npm test` needs no setup. CI also runs the e2e suite against a real Postgres 16.
- **Hash routing.** Deep links work without server rewrites on any static host.
- **Deploy target.** Render was the first choice (a free web service plus Postgres). Its Blueprint and even its free Postgres asked for a card, so I moved to Vercel Hobby plus Neon, both free with no card. The Express app needed only a 15-line serverless wrapper.

## What I cut

- Real-time collaborative editing (CRDT/WebSockets), comments, presence.
- Real authentication; version history; export.
- TypeScript and linting setup.
