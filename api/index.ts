// Vercel serverless entry: every /api/* and /healthz request is routed here (see vercel.json).
// The static frontend in dist/ is served by Vercel's CDN.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { buildApp } from '../server/bootstrap.ts';

let appPromise: Promise<Express> | undefined;
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  appPromise ??= buildApp().catch((err: unknown) => {
    appPromise = undefined;
    throw err;
  });
  try {
    const app = await appPromise;
    app(req, res);
  } catch (err) {
    console.error(err);
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'Service is starting or misconfigured. Try again shortly.' }));
  }
}
