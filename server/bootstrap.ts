import { createApp } from './app.ts';
import type { Express } from 'express';
import { createPool, migrate, seedWelcomeDoc, type Db } from './db.ts';

// Builds the app once per process (or per serverless instance). Schema setup is
// idempotent (CREATE TABLE IF NOT EXISTS, seed ON CONFLICT DO NOTHING), so it is
// safe on every cold start and never touches existing documents or shares.
export async function buildApp({ staticDir = null }: { staticDir?: string | null } = {}): Promise<Express> {
  const isProd = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
  const databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set. See README for setup.');
  const devOnly = process.env.NODE_ENV === 'development' || databaseUrl === 'memory';
  const sessionSecret =
    process.env.SESSION_SECRET || (devOnly && !isProd ? 'dev-only-secret-not-for-production-use' : null);
  if (!sessionSecret || sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET must be set to at least 32 characters.');
  }

  let db: Db;
  if (databaseUrl === 'memory') {
    // In-memory Postgres emulator (pg-mem, dev dependency) for quick local runs and e2e tests.
    const { createMemoryPool } = await import('./memdb.ts');
    db = createMemoryPool();
    console.warn('Using in-memory database: data will not persist.');
  } else {
    db = createPool(databaseUrl);
  }
  await migrate(db);
  await seedWelcomeDoc(db);
  // LOGIN_LIMIT_PER_MIN is only raised by the e2e run, which signs in more than 30 times a minute.
  const loginLimitPerMin = Number(process.env.LOGIN_LIMIT_PER_MIN) || undefined;
  return createApp({ db, sessionSecret, isProd, staticDir, loginLimitPerMin });
}
