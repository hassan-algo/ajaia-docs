// In-memory Postgres emulator (pg-mem, dev dependency) for tests and quick local runs.
import { newDb, DataType } from 'pg-mem';
import type { Db } from './db.ts';

export function createMemoryPool(): Db {
  const mem = newDb();
  // pg-mem implements few built-ins; add the real Postgres function the search query uses.
  mem.public.registerFunction({
    name: 'strpos',
    args: [DataType.text, DataType.text],
    returns: DataType.integer,
    implementation: (haystack: string, needle: string) => haystack.indexOf(needle) + 1,
  });
  const { Pool } = mem.adapters.createPg() as { Pool: new () => unknown };
  return new Pool() as Db;
}
