# Handover

- Live: https://ajaia-docs-eta-six.vercel.app (Vercel project `ajaia-docs` under "hassanalgo's projects", Hobby plan)
- Repo: https://github.com/hassan-algo/ajaia-docs (pushing to main auto-deploys to Vercel)
- Database: Neon free (resource `ajaia-docs-db`, region iad1), connected through Vercel Storage
- Env vars (Vercel > Project > Settings > Environment Variables): `DATABASE_URL` (added by Neon), `SESSION_SECRET` (random, set by hand). No secrets are in the repo.
- Deploy: `git push origin main`. Schema setup runs idempotently on cold start.
- Tests: `npm test` (14 API tests), `npm run test:e2e` (29 Playwright tests against a local server; do not point them at the live site, they create documents in the demo accounts)
- Remaining: record the video and put its URL in VIDEO_URL.txt; submit the submission text in the portal (prep notes are kept outside this repo).

## Drive folder
- https://drive.google.com/drive/folders/1WCcJWYKSSbaJId7JPQPUyCT7_ynbHwGB ("Ajaia - Hassan Anwar - Collaborative Docs", anyone with the link can view)
- Contents: a source zip (GitHub archive of the latest main commit at upload time; the short commit id is in the zip's file name, so no node_modules and no secrets), README.md, ARCHITECTURE.md, AI_WORKFLOW.md, HANDOVER.md, SUBMISSION.md, VIDEO_URL.txt, screenshots.
- To refresh after new commits: via Composio, trash the old file, then GOOGLEDRIVE_UPLOAD_FROM_URL with `https://codeload.github.com/hassan-algo/ajaia-docs/zip/<sha>` (zip) or `https://raw.githubusercontent.com/hassan-algo/ajaia-docs/<sha>/<file>`, parent folder id `1WCcJWYKSSbaJId7JPQPUyCT7_ynbHwGB`.
- After recording the video: put its URL in VIDEO_URL.txt (repo and Drive).

## Disk
- node_modules (~100 MB) is still in ~/ajaia-docs for local test runs. Delete it with `rm -rf ~/ajaia-docs/node_modules ~/ajaia-docs/dist` once the UI work is finished; Vercel builds remotely.
