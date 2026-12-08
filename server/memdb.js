// In-memory Postgres emulator (pg-mem, dev dependency) for tests and quick local runs.
import { newDb, DataType } from 'pg-mem';

export function createMemoryPool() {
  const mem = newDb();
  // pg-mem implements few built-ins; add the real Postgres function the search query uses.
  mem.public.registerFunction({
    name: 'strpos',
    args: [DataType.text, DataType.text],
    returns: DataType.integer,
    implementation: (haystack, needle) => haystack.indexOf(needle) + 1,
  });
  const { Pool } = mem.adapters.createPg();
  return new Pool();
}
