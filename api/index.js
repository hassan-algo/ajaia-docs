// Vercel serverless entry: every /api/* and /healthz request is routed here (see vercel.json).
// The static frontend in dist/ is served by Vercel's CDN.
import { buildApp } from '../server/bootstrap.js';

let appPromise;
export default async function handler(req, res) {
  appPromise ??= buildApp().catch((err) => {
    appPromise = undefined;
    throw err;
  });
  try {
    const app = await appPromise;
    return app(req, res);
  } catch (err) {
    console.error(err);
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'Service is starting or misconfigured. Try again shortly.' }));
  }
}
