// Long-running server (local dev, Docker, any Node host). Serves the API and the built frontend.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './bootstrap.js';

const staticDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
try {
  const app = await buildApp({ staticDir });
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, () => console.log(`Ajaia Docs listening on http://localhost:${port}`));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
