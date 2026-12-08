// Long-running server (local dev, Docker, any Node host). Serves the API and the built frontend.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './bootstrap.ts';

// dist/ sits at the repo root: one level up from server/ (tsx), two from build/server/ (compiled).
const here = path.dirname(fileURLToPath(import.meta.url));
const staticDir =
  [path.join(here, '..', 'dist'), path.join(here, '..', '..', 'dist')].find((d) => fs.existsSync(d)) ?? null;
try {
  const app = await buildApp({ staticDir });
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`Ajaia Docs listening on http://localhost:${port}`));
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
