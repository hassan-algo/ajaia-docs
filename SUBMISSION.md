# Submission: Ajaia Docs (Hassan Anwar)

- **Live app:** https://ajaia-docs-eta-six.vercel.app
- **Source:** https://github.com/hassan-algo/ajaia-docs (the same code is in the Drive folder)
- **Video (two Loom parts):** see VIDEO_URL.txt (Part 1, Part 2)

## Demo accounts (mock login, pick one on the sign-in screen)
- alice@demo.com: owns "Welcome to Ajaia Docs"
- bob@demo.com: has it shared with him (can edit)
- carol@demo.com: no access (use her to see 403 "Access denied")

## Included
- Source code (React + TipTap frontend, Express API, Postgres): `client/`, `server/`, `api/`
- Tests: `test/api.test.ts` (14 API tests), `e2e/*.spec.js` (29 Playwright tests, incl. a two-browser collaboration test), CI in `.github/workflows/ci.yml` (typecheck, lint, format check, tests)
- README.md (setup, features, security, trade-offs), ARCHITECTURE.md, AI_WORKFLOW.md, this file, VIDEO_URL.txt
- Screenshots: `docs/screenshots/` (desktop and phone)
- Sample import files: `samples/` (.md, .txt, .docx)

## What works
- Create, rename, edit, autosave (with status), reopen and delete documents (owner only, confirm dialog and 5-second Undo; shared users can remove a doc from their own list)
- Bold, italic, underline, H1-H3, bulleted and numbered lists, undo/redo, keyboard shortcuts
- Import .txt / .md / .docx (up to 1 MB) into a new editable document; other types are refused clearly
- Owner shares by email with edit or view-only access, and can revoke; one list shows your docs and docs shared with you ("Shared by" badge and role) with an All / Owned by me / Shared with me filter; non-shared users get 403
- Download a document as Markdown, HTML or Word (.docx); search documents by title or text
- Persistence in hosted Postgres (Neon); survives refresh and redeploy
- Validation and errors: title 1-120 chars, file type/size, unknown user, 401/403/404, sanitised HTML, rate limits

## Incomplete / known limits
- Mock login (seeded accounts), not real authentication
- Co-editing is near-real-time (versioned saves, 409 conflicts, presence, 5 s sync), not keystroke-live
- No version history
- In-memory rate limiting (per serverless instance)

## Next 2-4 hours
1. Live co-editing: Yjs + TipTap Collaboration over a hosted WebSocket provider, with named cursors
2. Version history (snapshot on save, restore) and PDF export
3. Real auth (magic link or OAuth) on the same session layer
4. TypeScript for the React client (server is strict TS with ESLint), plus a shared rate-limit store
