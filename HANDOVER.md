# Handover

- Live: https://ajaia-docs-eta-six.vercel.app (Vercel project `ajaia-docs` under "hassanalgo's projects", Hobby plan)
- Repo: https://github.com/hassan-algo/ajaia-docs (pushing to main auto-deploys to Vercel)
- Database: Neon free (resource `ajaia-docs-db`, region iad1), connected through Vercel Storage
- Env vars (Vercel > Project > Settings > Environment Variables): `DATABASE_URL` (added by Neon), `SESSION_SECRET` (random, set by hand). No secrets are in the repo.
- Deploy: `git push origin main`. Schema setup runs idempotently on cold start.
- Tests: `npm test` (API), `npm run test:e2e` (Playwright; set `E2E_BASE_URL=https://ajaia-docs-eta-six.vercel.app` to test the live site)
- Remaining: record the video and put its URL in VIDEO_URL.txt; submit SUBMISSION_TEXT.md in the portal.

## Drive folder
- https://drive.google.com/drive/folders/1WCcJWYKSSbaJId7JPQPUyCT7_ynbHwGB ("Ajaia - Hassan Anwar - Collaborative Docs", anyone with the link can view)
- Contents: ajaia-docs-source.zip (GitHub archive of commit 15794cd, so no node_modules and no secrets), README.md, ARCHITECTURE.md, AI_WORKFLOW.md, SUBMISSION.md, VIDEO_URL.txt, 4 screenshots.
- To refresh after new commits: via Composio, trash the old file, then GOOGLEDRIVE_UPLOAD_FROM_URL with `https://codeload.github.com/hassan-algo/ajaia-docs/zip/<sha>` (zip) or `https://raw.githubusercontent.com/hassan-algo/ajaia-docs/<sha>/<file>`, parent folder id `1WCcJWYKSSbaJId7JPQPUyCT7_ynbHwGB`.
- After recording the video: put its URL in VIDEO_URL.txt (repo and Drive).

## Disk
- node_modules (~100 MB) is still in ~/ajaia-docs for local test runs. Delete it with `rm -rf ~/ajaia-docs/node_modules ~/ajaia-docs/dist` once the UI work is finished; Vercel builds remotely.
