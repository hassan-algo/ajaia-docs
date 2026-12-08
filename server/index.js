import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createPool, migrate, seedWelcomeDoc } from './db.js';

const isProd = process.env.NODE_ENV === 'production';
const databaseUrl = process.env.DATABASE_URL;
const sessionSecret = process.env.SESSION_SECRET || (isProd ? null : 'dev-only-secret');
if (!databaseUrl) {
  console.error('DATABASE_URL is not set. See README for local setup.');
  process.exit(1);
}
if (!sessionSecret) {
  console.error('SESSION_SECRET is not set.');
  process.exit(1);
}

// DATABASE_URL=memory runs on an in-memory Postgres emulator (pg-mem, dev dependency):
// handy for a quick local try-out and e2e tests. Data is lost on restart.
let db;
if (databaseUrl === 'memory') {
  const { newDb } = await import('pg-mem');
  const { Pool } = newDb().adapters.createPg();
  db = new Pool();
  console.warn('Using in-memory database: data will not persist.');
} else {
  db = createPool(databaseUrl);
}
await migrate(db);
await seedWelcomeDoc(db);

const staticDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const app = createApp({ db, sessionSecret, isProd, staticDir });
const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Ajaia Docs listening on http://localhost:${port}`));
