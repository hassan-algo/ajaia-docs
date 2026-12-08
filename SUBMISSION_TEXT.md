## Ajaia Docs: Hassan Anwar

**Live app:** https://ajaia-docs-eta-six.vercel.app
**Drive folder (source, docs, screenshots):** https://drive.google.com/drive/folders/1WCcJWYKSSbaJId7JPQPUyCT7_ynbHwGB
**Repo:** https://github.com/hassan-algo/ajaia-docs (CI: API + Playwright e2e on Postgres 16, green)

### Demo accounts (mock login, no passwords; pick one on the sign-in screen)
- `alice@demo.com`: owns "Welcome to Ajaia Docs"
- `bob@demo.com`: has the welcome doc shared with him (can edit)
- `carol@demo.com`: no access (shows 403 "Access denied")

### Test sharing in 60 seconds
1. Sign in as **Alice** and click **+ New document**. Type a title and some text, and use **B / H1 / • List**. The status shows "All changes saved".
2. In the **Share** panel, type `bob@demo.com` and click **Add person**. (Try `nobody@demo.com` first to see the clear error.)
3. Switch user (top right) to **Bob**. The doc is under **Shared with me**. Open it and edit; it saves.
4. Switch to **Carol** and paste the same document URL. She gets **Access denied** (the API returns 403).
5. Reload at any point: everything is persisted in Postgres.

### What works
- Create, rename, edit, autosave (Saving / Saved / Retry status, Cmd/Ctrl+S, warning before leaving with unsaved changes), reopen and delete
- Rich text: bold, italic, underline, H1-H3, bulleted and numbered lists, undo/redo
- Import **.txt, .md, .docx (up to 1 MB)** into a new editable document; other types are refused clearly
- Sharing: owner grants **Can edit** or **View only** access by email and can revoke it; "My documents" and "Shared with me" are separate; the server enforces access on every route
- Download as **Markdown, HTML or Word (.docx)**, with the same access check; search by title or text
- Persistence: hosted Postgres (Neon); survives refresh and redeploys
- Validation and security: zod on every route, server-side HTML sanitising (XSS), signed httpOnly cookie, CSP/HSTS, rate limiting, 401/403/404/413/415/422 handling, no stack traces to clients

### Incomplete
- Mock login only; no real-time co-editing (the last save wins); no version history

### Next 2-4 hours
1. Real-time collaboration (Yjs + TipTap Collaboration) with presence
2. Version history and PDF export
3. Real auth (magic link or OAuth); TypeScript strict + ESLint

### Architecture (short)
React 19 + TipTap 3 (Vite) → Express 5 API → Postgres. One codebase: Vercel serverless function in production, plain Node server locally. Documents are stored as sanitised HTML (imports produce HTML naturally). A single `loadDocFor(user, id, need)` gate decides owner, edit, view or none. Schema setup is idempotent on boot. Render was dropped because it needed a card even for free Postgres; Vercel Hobby + Neon are both free with no card.

### Tests
- `npm test`: 8 API tests (node:test on in-memory Postgres). They cover **non-shared user gets 403, shared user can read**, view-only can't edit, revoke, validation, XSS stripping, .md/.txt/.docx import with error cases, export, and access-scoped search.
- `npm run test:e2e`: 3 Playwright tests (create/format/rename/reload persistence, .md import, share to Bob plus Carol denied), run locally, **against the live URL**, and in CI.

### AI workflow (short)
I built this by directing Claude Code agents: they scaffolded the API, editor, tests and docs while I set scope and reviewed. I rejected some suggestions: TypeScript conversion (time box) and 404-instead-of-403 (the brief asks for 403). Checking caught real issues: Playwright flagged two ambiguous "Share" buttons, and the Vercel logs showed a production crash (an ESM-only dependency) that the first fix did not solve. I fixed it with a dependency pin and verified it live. Details are in AI_WORKFLOW.md.

**Video:** see VIDEO_URL.txt (to be added)
