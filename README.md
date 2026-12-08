# Ajaia Docs

[![CI](https://github.com/hassan-algo/ajaia-docs/actions/workflows/ci.yml/badge.svg)](https://github.com/hassan-algo/ajaia-docs/actions/workflows/ci.yml)

A lightweight, Google-Docs-style document editor with file import and sharing.

**Live:** https://ajaia-docs-eta-six.vercel.app  ·  **Repo:** https://github.com/hassan-algo/ajaia-docs

![Editor with share panel](docs/screenshots/2-editor-sharing.png)

## Demo accounts (mock login, no passwords)

| Account | Use it to |
|---|---|
| `alice@demo.com` | Owner of the seeded "Welcome" document |
| `bob@demo.com` | Has the welcome doc shared with him (can edit) |
| `carol@demo.com` | Has nothing shared, so she gets "Access denied" |

Pick an account on the sign-in screen, or switch accounts any time from the menu in the top right.

## Features

- **Documents:** create, rename (click the title), edit in the browser, and delete (owner only). Autosave runs about 0.7 s after you stop typing, with a visible *Saving… / All changes saved / Not saved, Retry* status. `Cmd/Ctrl+S` saves immediately. If you try to leave with unsaved changes, the browser warns you.
- **Rich text (TipTap):** bold, italic, underline, H1-H3, bulleted and numbered lists, undo and redo. The usual shortcuts work (`Cmd/Ctrl+B/I/U`, `Cmd/Ctrl+Alt+1/2/3`, `Cmd/Ctrl+Shift+7/8`).
- **File import:** **.txt, .md and .docx, up to 1 MB**. Each file becomes a *new* editable document named after the file. Markdown keeps headings, emphasis and lists; .docx is converted with mammoth; for .txt, blank lines separate paragraphs. Any other type is refused with a clear message. Sample files are in [`samples/`](samples).
- **Sharing:** every document has one owner. The owner can share it by email with **Can edit** or **View only** access, and can remove access later. The home page separates **My documents** from **Shared with me**. View-only users get a read-only editor, and the server also refuses their writes.
- **Export:** download any document you can read as **Markdown, HTML or Word (.docx)** (`GET /api/documents/:id/export?format=md|html|docx`, same access check; the filename comes from the title).
- **Search:** `GET /api/documents?q=` does a case-insensitive literal match on title and text, only within documents you can access.
- **Persistence:** documents (stored as sanitised HTML) and shares are kept in Postgres, so they survive refreshes, restarts and redeploys.

## Run locally

Requires Node 22+ (sanitize-html pulls in an ES-module-only parser that needs `require(esm)`).

```bash
npm install
npm run build                          # build the frontend into dist/
DATABASE_URL=memory npm start          # quick try-out: in-memory Postgres emulator, data resets on restart
# or, with a real Postgres:
DATABASE_URL=postgres://user:pass@localhost:5432/ajaia SESSION_SECRET=$(openssl rand -hex 32) npm start
```

Open http://localhost:3000. Tables and demo users are created automatically on first start (the setup is idempotent).

For frontend hot reload, run `DATABASE_URL=memory npm start` in one terminal and `npx vite` in another, then open the Vite URL. It proxies `/api` to port 3000.

| Env var | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (`?sslmode=require` for hosted DBs), or `memory` |
| `SESSION_SECRET` | yes, except with `DATABASE_URL=memory` | HMAC key for the session cookie, at least 32 characters |
| `PORT` | no | Defaults to 3000 |

## Tests

```bash
npm test            # API tests: node:test against an in-memory Postgres (pg-mem), no setup needed
npm run test:e2e    # Playwright (Chromium): needs `npx playwright install chromium` once, and `npm run build`
```

- **API tests (8):** 401 without a session; forged cookie rejected; **non-shared user gets 403, shared user can read**; view-only users cannot edit; revoking access works; only the owner can share; sharing to an unknown user gives a clear 404; title length and empty-update validation; XSS payloads are stripped from stored HTML; .md/.txt/.docx import; unsupported types (415), oversize files (413) and corrupt .docx (422); export to md/html/docx (403 for outsiders); search scoped to accessible documents.
- **E2E tests (3, Playwright):** create, format, rename, autosave, then reload and check that everything persisted; import a .md file, and an unsupported type is refused; share with Bob, check it shows under "Shared with me", and check that Carol sees "Access denied".
- CI (GitHub Actions) runs both suites on every push, with the e2e suite against a **real Postgres 16** service.

## Security

- **Access control on every document route:** a single `loadDocFor(user, id, need)` check decides read, edit or owner rights. Unknown ids return 404 and documents you cannot access return 403 (the brief asks for 403; see Trade-offs).
- **Session:** a signed (HMAC-SHA256, timing-safe compare) `httpOnly`, `SameSite=Lax` cookie, set `Secure` in production. The cookie only names a seeded user id. This is a mock login, not real authentication.
- **Input validation:** zod schemas on every body (title 1-120 chars, content up to 1 MB, share role `edit|view`, email format). Unknown fields are rejected.
- **XSS:** document HTML is sanitised **server-side** with an allowlist (sanitize-html) on every write and import, so scripts, event handlers, `javascript:` URLs, images and iframes are stripped. A strict CSP (helmet on the API, `vercel.json` headers for static files) is a second layer.
- **SQL:** parameterised queries only.
- **Uploads:** extension allowlist, 1 MB limit, in-memory only (never written to disk); bad files get 413/415/422.
- **Rate limiting:** 300 API requests/min per IP, and 30 logins/min.
- **Errors:** JSON messages only. Stack traces are never sent to clients (500 returns "Something went wrong").
- **Secrets** come only from environment variables. `.env` is git-ignored.

## Deployment

Deployed on **Vercel** (Hobby, free): the Vite build is served from Vercel's CDN, and the Express API runs as a single serverless function (`api/index.js`). The database is a **free hosted Postgres (Neon)** connected through `DATABASE_URL`. `server/index.js` is the same app as a long-running server for any other Node host.

## Trade-offs and what I'd do next

- **Mock auth.** A switcher over seeded accounts, as the brief allows. Next: real auth (OAuth or magic link) on top of the same session layer.
- **403 vs 404.** Returning 404 for documents you cannot access would avoid confirming that an id exists. I kept 403 because the brief asks for it explicitly.
- **No real-time co-editing.** The last save wins, at document level. Next: Yjs + TipTap Collaboration over WebSockets, with presence cursors.
- **JavaScript, not TypeScript.** Chosen for the time box, with behaviour pinned by tests. Next: TypeScript (strict) plus ESLint.
- **Rate limiting is in-memory per instance.** Next: a shared store (Redis/Upstash).
- Also next: version history, PDF export, and comments.

More detail is in [ARCHITECTURE.md](ARCHITECTURE.md), [AI_WORKFLOW.md](AI_WORKFLOW.md) and [SUBMISSION.md](SUBMISSION.md).
