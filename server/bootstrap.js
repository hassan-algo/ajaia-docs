import { createApp } from './app.js';
import { createPool, migrate, seedWelcomeDoc } from './db.js';

// Builds the app once per process (or per serverless instance). Schema setup is
// idempotent (CREATE TABLE IF NOT EXISTS, seed ON CONFLICT DO NOTHING), so it is
// safe on every cold start and never touches existing documents or shares.
export async function buildApp({ staticDir = null } = {}) {
  const isProd = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set. See README for setup.');
  const devOnly = process.env.NODE_ENV === 'development' || databaseUrl === 'memory';
  const sessionSecret = process.env.SESSION_SECRET || (devOnly && !isProd ? 'dev-only-secret-not-for-production-use' : null);
  if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET must be set to at least 32 characters.');
  }

  let db;
  if (databaseUrl === 'memory') {
    // In-memory Postgres emulator (pg-mem, dev dependency) for quick local runs and e2e tests.
    const { newDb } = await import('pg-mem');
    const { Pool } = newDb().adapters.createPg();
    db = new Pool();
    console.warn('Using in-memory database: data will not persist.');
  } else {
    db = createPool(databaseUrl);
  }
  await migrate(db);
  await seedWelcomeDoc(db);
  return createApp({ db, sessionSecret, isProd, staticDir });
}
