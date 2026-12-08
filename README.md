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

- **Documents:** create, rename (click the title), edit in the browser, and delete. The owner deletes from the card's menu or the editor's menu: a dialog asks to confirm, then an **Undo** toast stays for about 5 seconds before the delete is sent. Someone the document is shared with gets **Remove from my list** instead, which drops only their own access. Autosave runs about 0.7 s after you stop typing, with a visible *Saving… / All changes saved / Not saved, Retry* status. `Cmd/Ctrl+S` saves immediately. If you try to leave with unsaved changes, the browser warns you.
- **Rich text (TipTap):** bold, italic, underline, H1-H3, bulleted and numbered lists, undo and redo. The usual shortcuts work (`Cmd/Ctrl+B/I/U`, `Cmd/Ctrl+Alt+1/2/3`, `Cmd/Ctrl+Shift+7/8`).
- **File import:** **.txt, .md and .docx, up to 1 MB**. Each file becomes a *new* editable document named after the file. Markdown keeps headings, emphasis and lists; .docx is converted with mammoth; for .txt, blank lines separate paragraphs. Any other type is refused with a clear message. Sample files are in [`samples/`](samples).
- **Sharing:** every document has one owner. The owner can share it by email with **Can edit** or **View only** access, and can remove access later. The home page shows one list: your documents and the ones shared with you, newest edit first, each shared one with a **Shared by** badge and its role. **All / Owned by me / Shared with me** narrows the list, and search covers both. View-only users get a read-only editor, and the server also refuses their writes.
- **Export:** download any document you can read as **Markdown, HTML or Word (.docx)** (`GET /api/documents/:id/export?format=md|html|docx`, same access check; the filename comes from the title).
- **Search:** `GET /api/documents?q=` does a case-insensitive literal match on title and text, only within documents you can access.
- **Persistence:** documents (stored as sanitised HTML) and shares are kept in Postgres, so they survive refreshes, restarts and redeploys.
- **Several people on one document (near-real-time):** every save carries the version it was based on, and a save based on an older version is refused with a 409, so nobody's work is overwritten silently. Open tabs sync every 5 seconds: you see who else has the document open ("Bob is editing"), an idle tab loads someone else's saved changes in place ("Updated by Bob just now"), and if you both changed it you get a calm banner: **Keep mine**, **Use theirs** or **Copy mine to a new doc**. This is not keystroke-level co-editing; see Trade-offs.

## Run locally

Requires Node 22+ (sanitize-html pulls in an ES-module-only parser that needs `require(esm)`).

```bash
npm install
npm run build && npm run build:server  # frontend into dist/, server (TypeScript) compiled into build/
DATABASE_URL=memory npm start          # quick try-out: in-memory Postgres emulator, data resets on restart
# or, with a real Postgres:
DATABASE_URL=postgres://user:pass@localhost:5432/ajaia SESSION_SECRET=$(openssl rand -hex 32) npm start
```

Open http://localhost:3000. Tables and demo users are created automatically on first start (the setup is idempotent).

For development, `DATABASE_URL=memory npm run dev` runs the TypeScript server with `tsx watch` plus Vite (open the Vite URL; it proxies `/api` to port 3000).

| Env var | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (`?sslmode=require` for hosted DBs), or `memory` |
| `SESSION_SECRET` | yes, except with `DATABASE_URL=memory` | HMAC key for the session cookie, at least 32 characters |
| `PORT` | no | Defaults to 3000 |
| `LOGIN_LIMIT_PER_MIN` | no | Sign-in rate limit per minute, default 30. Only the e2e config raises it; production keeps 30 |

## Code quality

The server, the Vercel function and the API tests are **TypeScript with `strict: true`**. Request bodies are typed from the same zod schemas that validate them (`z.infer`), and database rows have their own types. The React client is still JavaScript (JSX), but it is linted.

```bash
npm run typecheck     # tsc --noEmit, strict
npm run lint          # ESLint flat config: typescript-eslint (type-aware) on server/api/tests, react-hooks on the client
npm run format:check  # Prettier (server, api, tests, configs)
```

CI runs typecheck, lint, format check and a server compile before the tests.

## Tests

```bash
npm test            # API tests: node:test (via tsx) against an in-memory Postgres (pg-mem), no setup needed
npm run test:e2e    # Playwright (Chromium): needs `npx playwright install chromium` once, and `npm run build`
```

- **API tests (14):** 401 without a session; forged cookie rejected; **non-shared user gets 403, shared user can read**; view-only users cannot edit; revoking access works; only the owner can share; sharing to an unknown user gives a clear 404; title length and empty-update validation; XSS payloads are stripped from stored HTML; .md/.txt/.docx import; unsupported types (415), oversize files (413) and corrupt .docx (422); export to md/html/docx (403 for outsiders); search scoped to accessible documents; a save based on a stale version gets 409 with the latest version and overwrites nothing; presence is visible to editors and 403 for outsiders; errors are JSON with a request id; rate limiting answers a JSON 429; only the owner can delete (others get 403, the document is 404 afterwards for everyone), and a shared user can remove it from their own list while it stays with the owner.
- **E2E tests (29, Playwright, `npx playwright test --list` for all):**
  - *Core:* create, format, rename, autosave, then reload and check that everything persisted; import a .md file (unsupported types are refused); search and find in document; download as Markdown; delete with confirm and Undo.
  - *Sharing and collaboration:* share with Bob, it shows under "Shared with me" and in his default list with the Shared by badge, Carol sees "Access denied"; two browser contexts (Alice and Bob) on one document: each sees the other is editing, Bob's edit appears on Alice's screen, and overlapping edits raise the conflict banner without losing either version.
  - *Errors:* page not found, document not found, no access, server error with Try again, offline, expired session, rate limited (429), and the app script failing to load; harmless browser noise (ResizeObserver, aborted requests, cross-origin "Script error") shows no error toast.
  - *Phone and UI:* bottom navigation, docked toolbar and share sheet with no sideways scroll; the toolbar stays on screen while scrolling a long document; profile menu (desktop and phone sheet); theme switch that survives a reload; the document's ⋯ sheet shows Delete uncovered with a one-row header; Bob's default list shows Alice's shared doc at 390 and 412 px.
  - E2E runs against a local server (`npm run test:e2e`) and in CI, never against the live site, so the demo accounts stay clean.
- CI (GitHub Actions) runs both suites on every push, with the e2e suite against a **real Postgres 16** service.

## Security

- **Access control on every document route:** a single `loadDocFor(user, id, need)` check decides read, edit or owner rights. Unknown ids return 404 and documents you cannot access return 403 (the brief asks for 403; see Trade-offs).
- **Session:** a signed (HMAC-SHA256, timing-safe compare) `httpOnly`, `SameSite=Lax` cookie, set `Secure` in production. The cookie only names a seeded user id. This is a mock login, not real authentication.
- **Input validation:** zod schemas on every body (title 1-120 chars, content up to 1 MB, share role `edit|view`, email format). Unknown fields are rejected.
- **XSS:** document HTML is sanitised **server-side** with an allowlist (sanitize-html) on every write and import, so scripts, event handlers, `javascript:` URLs, images and iframes are stripped. A strict CSP (helmet on the API, `vercel.json` headers for static files) is a second layer.
- **SQL:** parameterised queries only.
- **Uploads:** extension allowlist, 1 MB limit, in-memory only (never written to disk); bad files get 413/415/422.
- **Rate limiting:** 300 API requests/min per IP, and 30 logins/min.
- **Client errors:** an unexpected error shows one error toast (at most once per 30 seconds) and is logged with `console.error`; harmless browser noise is ignored. Success actions show no toast; the only other toast is the delete **Undo**.
- **Errors:** JSON `{error, requestId}` only, with the same id in an `x-request-id` header and in the server log. Stack traces are never sent to clients (500 returns "Something went wrong").
- **Secrets** come only from environment variables. `.env` is git-ignored.

## Deployment

Deployed on **Vercel** (Hobby, free): the Vite build is served from Vercel's CDN, and the Express API runs as a single serverless function (`api/index.ts`, compiled by Vercel). The database is a **free hosted Postgres (Neon)** connected through `DATABASE_URL`. `server/index.ts` (compiled with `npm run build:server`) is the same app as a long-running server for any other Node host.

## Trade-offs and what I'd do next

- **Mock auth.** A switcher over seeded accounts, as the brief allows. Next: real auth (OAuth or magic link) on top of the same session layer.
- **403 vs 404.** Returning 404 for documents you cannot access would avoid confirming that an id exists. I kept 403 because the brief asks for it explicitly.
- **Near-real-time, not live co-editing.** Concurrent editing is safe (versioned saves, 409 on conflict, presence and 5-second sync), but two people do not see each other's keystrokes or cursors. Vercel's serverless functions cannot hold WebSockets, so live editing needs a hosted realtime service. Next: Yjs + TipTap Collaboration over Supabase Realtime or Hocuspocus, with the Yjs state saved in Postgres; see ARCHITECTURE.md for how access control would work.
- **The client is still JavaScript.** The server, API function and tests are strict TypeScript and everything is linted; converting the React components to TSX is the next step.
- **Rate limiting is in-memory per instance.** Next: a shared store (Redis/Upstash).
- Also next: version history, PDF export, and comments.

More detail is in [ARCHITECTURE.md](ARCHITECTURE.md), [AI_WORKFLOW.md](AI_WORKFLOW.md) and [SUBMISSION.md](SUBMISSION.md).
