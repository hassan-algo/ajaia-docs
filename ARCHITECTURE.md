# Architecture

```
 Browser (React 19 + TipTap 3, Vite build)
   │  hash routes: #/ (lists)  #/doc/:id (editor)
   │  fetch /api/* with an httpOnly session cookie
   ▼
 Express 5 app (server/app.ts, TypeScript strict)  ── one codebase, two entry points:
   │    api/index.ts     → Vercel serverless function (production, compiled by Vercel)
   │    server/index.ts  → long-running Node server (tsx in dev, tsc build for npm start)
   │  helmet CSP · rate limit · zod validation · sanitize-html · multer (memory, 1 MB)
   │  loadDocFor(user, id, need)  ← the single access-control gate
   ▼
 Postgres (Neon free tier in production, pg-mem in tests)
   users(id, email, name)
   documents(id, owner_id → users, title, content HTML, version, updated_by → users, created_at, updated_at)
   shares(document_id → documents ON DELETE CASCADE, user_id → users, role 'edit'|'view')
   doc_presence(document_id → documents, user_id → users, last_seen)
```

## What I prioritised, and why

1. **A complete, reliable core loop:** create, edit, autosave, reload. This is what a reviewer tries first. Autosave is debounced, shows its status, retries after an error, and warns before you leave with unsaved changes.
2. **Sharing that is actually enforced:** every document route goes through one function that resolves the user's role (owner, edit, view, or none). That makes the rules easy to read and to test. The "403 for non-shared user, 200 for shared user" path is covered at both the API and the browser level.
3. **Persistence that survives redeploys:** a managed Postgres, not SQLite on an ephemeral disk. Schema setup is idempotent (`CREATE TABLE IF NOT EXISTS`, seed `ON CONFLICT DO NOTHING`), so it is safe on every boot or cold start and never touches existing data.
4. **Security basics done properly** rather than many half-features (see the README's Security section).

## Key decisions

- **HTML as the storage format** (not ProseMirror JSON). Imports (Markdown via `marked`, .docx via `mammoth`, .txt) all produce HTML naturally, TipTap loads HTML directly, and server-side sanitising is simple with an allowlist. The cost is a less structured format, which matters only for future features like diffing.
- **One deployable service.** The frontend and API share one origin, so there is no CORS and the cookie can be SameSite=Lax.
- **pg-mem for tests.** The API tests run real SQL against an in-memory Postgres emulator, so `npm test` needs no setup. CI also runs the e2e suite against a real Postgres 16.
- **Hash routing.** Deep links work without server rewrites on any static host.
- **Deploy target.** Render was the first choice (a free web service plus Postgres). Its Blueprint and even its free Postgres asked for a card, so I moved to Vercel Hobby plus Neon, both free with no card. The Express app needed only a 15-line serverless wrapper.

## Several editors on one document

Near-real-time, built to fit serverless (no long-lived connections):

- **Versioned saves.** `documents.version` goes up on every save. Autosave sends `baseVersion`; the server runs `UPDATE ... WHERE id = $1 AND version = $2`, so check and write are one atomic statement. If someone saved first, the answer is **409** with the latest title, content, version and who saved it. Nothing is overwritten silently.
- **Presence and sync.** An open document sends a heartbeat every 5 seconds (`POST /api/documents/:id/presence`, access-checked through `loadDocFor` like every other route). It upserts `doc_presence` and returns the others seen in the last 30 seconds plus the current version, so one request serves both presence and change polling. Leaving the page deletes the row.
- **In the editor.** If the version moved on and this tab has nothing unsaved, the new content is loaded in place (the caret is kept where possible) with "Updated by Bob just now". If both changed, the 409 shows a banner: **Keep mine** (save again on top of their version), **Use theirs**, or **Copy mine to a new doc**. View-only users get updates too.
- **Cost:** 12 requests a minute per open tab, well under the 300/min rate limit.

**Next step: live co-editing.** Yjs + TipTap Collaboration (and CollaborationCaret for named cursors) over a hosted WebSocket service, because Vercel functions cannot hold sockets: Supabase Realtime (free) or a small Hocuspocus server. Access control would stay on our server: after `loadDocFor`, the API mints a short-lived JWT scoped to the channel `doc:<id>` and to the user's role, and the realtime service only admits clients with a valid token for that channel (on Supabase, private channels plus an RLS policy on `realtime.messages`). View-only users would receive updates with a read-only editor. The Yjs state would be stored in Postgres as the source of truth, with the HTML snapshot kept for lists, search and export; the first person to open a document seeds it from the stored HTML. The versioned saves above would remain the fallback when the socket is down.

## Deleting documents

- **Owner only.** `DELETE /api/documents/:id` goes through `loadDocFor(user, id, 'owner')`, so anyone else gets 403. It removes the document's shares and presence rows with it (the foreign keys also cascade), and the document is 404 afterwards for everyone.
- **Remove from my list.** A shared user cannot delete someone else's document. `DELETE /api/documents/:id/shares/me` drops only their own share row; the owner and other collaborators keep it.
- **Undo is a delayed delete.** After the confirm dialog, the client hides the document at once and shows an Undo toast; the request is sent only after about 5 seconds. Undo simply cancels the timer, so nothing has to be restored on the server and the schema needs no `deleted_at` filter on every query. If the page is closed during those seconds, the pending delete is sent with `fetch(..., { keepalive: true })`; if even that fails, the document survives, which is the safe way to fail. The cost: another tab can see the document for those few seconds.

## Documents list

- **One list.** `GET /api/documents` returns `owned` and `shared`; the client merges them, newest edit first, and marks each shared doc with **Shared by** and its role. **All / Owned by me / Shared with me** filters the merged list, and search covers both.

## Phone layout

- One-row header, bottom tabs and a formatting toolbar docked at the bottom.
- Bottom sheets and dialogs are rendered at the top level of the page (a React portal on `body`) on one z-index scale, so nothing covers them; the docked toolbar hides while a sheet or dialog is open.

## Code quality

- **TypeScript, strict**, for `server/`, `api/` and the API tests (`tsconfig.json`). Request bodies are typed from the zod schemas (`z.infer<typeof schemas.updateDoc>` and so on), database rows have interfaces, and `req.user` is a typed module augmentation. Relative imports name the `.ts` file and `rewriteRelativeImportExtensions` turns them into `.js` on compile, which is what lets Vercel trace the server code from `api/index.ts`.
- **ESLint** (flat config): typescript-eslint's type-aware recommended rules on the TypeScript, react-hooks rules on the React client. **Prettier** for formatting. CI runs typecheck, lint, format check and a server compile before the API and e2e tests.
- The React client is still JavaScript; it is linted but not type-checked.

## What I cut

- Live keystroke-level co-editing and named cursors (see above), comments.
- Real authentication; version history.
- TypeScript for the React client (the server is TypeScript).
