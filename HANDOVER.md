# Handover

- Live: https://ajaia-docs-eta-six.vercel.app (Vercel project `ajaia-docs` under "hassanalgo's projects", Hobby plan)
- Repo: https://github.com/hassan-algo/ajaia-docs (pushing to main auto-deploys to Vercel)
- Database: Neon free (resource `ajaia-docs-db`, region iad1), connected through Vercel Storage
- Env vars (Vercel > Project > Settings > Environment Variables): `DATABASE_URL` (added by Neon), `SESSION_SECRET` (random, set by hand). No secrets are in the repo.
- Deploy: `git push origin main`. Schema setup runs idempotently on cold start.
- Tests: `npm test` (API), `npm run test:e2e` (Playwright; set `E2E_BASE_URL=https://ajaia-docs-eta-six.vercel.app` to test the live site)
- Remaining: record the video and put its URL in VIDEO_URL.txt; submit SUBMISSION_TEXT.md in the portal.
