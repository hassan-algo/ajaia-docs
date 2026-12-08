import pg from 'pg';

export const SEED_USERS = [
  { email: 'alice@demo.com', name: 'Alice Owner' },
  { email: 'bob@demo.com', name: 'Bob Collaborator' },
  { email: 'carol@demo.com', name: 'Carol Outsider' },
];

// The one database method the app uses; pg.Pool and the pg-mem test pool both provide it.
export type Db = Pick<pg.Pool, 'query'>;

export function createPool(connectionString: string): Db {
  // TLS comes from the connection string (?sslmode=require for hosted Postgres).
  return new pg.Pool({ connectionString, max: process.env.VERCEL ? 2 : 5 });
}

// Idempotent: safe to run on every boot. Tables are only created if missing,
// so documents and shares survive restarts and redeploys.
export async function migrate(db: Db): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS shares (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT NOT NULL DEFAULT 'edit',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (document_id, user_id)
  )`);
  // Concurrent editing: every save bumps version; a save based on an older version is refused (409).
  await db.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1');
  await db.query('ALTER TABLE documents ADD COLUMN IF NOT EXISTS updated_by INTEGER REFERENCES users(id)');
  // Presence: who has the document open (heartbeat every few seconds).
  await db.query(`CREATE TABLE IF NOT EXISTS doc_presence (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (document_id, user_id)
  )`);
  for (const u of SEED_USERS) {
    await db.query('INSERT INTO users (email, name) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING', [u.email, u.name]);
  }
}

// Seed one welcome document (owned by Alice, shared with Bob) on an empty database,
// so a reviewer sees both lists populated straight away.
export async function seedWelcomeDoc(db: Db): Promise<void> {
  const { rows } = await db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM documents');
  if (rows[0].n > 0) return;
  const userId = async (email: string) =>
    (await db.query<{ id: number }>('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
  const aliceId = await userId('alice@demo.com');
  const bobId = await userId('bob@demo.com');
  const html = [
    '<h1>Welcome to Ajaia Docs</h1>',
    '<p>This document is owned by <strong>Alice</strong> and shared with <em>Bob</em> (can edit).</p>',
    '<h2>Try it</h2>',
    '<ul><li>Switch user in the top right</li><li>Format text with the toolbar</li><li>Share a document from its Share panel</li></ul>',
    '<ol><li>Changes save automatically</li><li>Reload the page: your work is still here</li></ol>',
  ].join('');
  const doc = (
    await db.query<{ id: number }>(
      'INSERT INTO documents (owner_id, title, content) VALUES ($1, $2, $3) RETURNING id',
      [aliceId, 'Welcome to Ajaia Docs', html],
    )
  ).rows[0];
  await db.query('INSERT INTO shares (document_id, user_id, role) VALUES ($1, $2, $3)', [doc.id, bobId, 'edit']);
}
