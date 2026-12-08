# UI handover (ajaia-ui-polish)

Branch: `chief/ajaia-ui-polish-546ed3` (worktree `/Users/hassananwar/.chief/worktrees/ajaia-docs-ajaia-ui-polish-546ed3`).
On `main` (live, CI green as of f83c25b): d0a2b8f, 58332d4, f83c25b, 4ebbdb4.
The branch has one more WIP commit on top (error-screen groundwork). It builds and all 8 e2e tests pass, but it is NOT pushed to main yet.

## Environment gotchas
- Node is not on PATH: `export PATH=~/.nvm/versions/node/v22.14.0/bin:$PATH`.
- Do not run `playwright install`. Use `PW_CHROMIUM_PATH=$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell npx playwright test`.
- e2e FAILS when run from the worktree: the path contains `/.chief/`, and Express `sendFile` refuses dotfile paths, so every page returns `{"error":"Something went wrong"}`. Run from a copy instead: `/tmp/ajaia-ui-e2e` (rsync the repo without node_modules/.git, then symlink node_modules). That copy already exists, with `node_modules` symlinked to the worktree. Refresh it with `rsync -a client e2e /tmp/ajaia-ui-e2e/`.
- Don't run e2e against the live URL: it fills the demo accounts with test docs.
- check_page can't sign in (empty profile, no clicks), so it only sees the login screen. For screenshots of signed-in screens use `/tmp/ajaia-ui-e2e/scripts-tmp/shoot.mjs <baseUrl> <outDir>` (desktop + phone: login, home, doc, share, download, Bob's shared view; also reports overflow and tap targets under 44px) and `scrolled.mjs` (long doc, scrolled). Add `colorScheme: 'dark'` to the contexts for dark mode.
- `position: sticky` needs `overflow-x: clip` on html/body, not `hidden` (fixed in f83c25b).
- Pushing to main redeploys Vercel. Before each push: `git fetch && git rebase origin/main`, then run `npm test` and the e2e suite.

## File split
- UI builder (this job / the next one): `client/**` (src, index.html, public/) and `e2e/docs.spec.js`.
- ajaia-ts-quality: `server/`, `api/`, `test/`, root configs (package.json, tsconfig, eslint, prettier, vercel.json), `.github/`, docs (README, ARCHITECTURE, SUBMISSION_TEXT). It is waiting for a "frontend done" message before it converts or lints `client/`.
- ajaia-ts-quality is adding on the server: JSON `{error, requestId}` for every error, an `x-request-id` header, a JSON 429, and no stack traces. The client's `api.js` already reads `requestId` from the body or the header.
- Ask ajaia-ts-quality to add a Vercel SPA rewrite for unknown paths (e.g. `/foo`) to `/index.html`. Vercel currently serves its own 404 for those.

## Done (on main, live)
- Doc cards: a mini-page preview of the snippet, owner avatar and name (shared docs), shared-with avatar stack, relative "Edited …" time, a Shared / Private / Can edit / View only pill, and a corner fold on shared cards. Skeleton loaders. Empty states with an icon and one CTA.
- Import preview: .txt/.md render in a sandboxed iframe dialog before the doc is created ("Create document"). .docx imports straight away, and the editor is the preview.
- Copy pass across login, home, empty states, errors, toasts, share and save status.
- List search: client-side on title + snippet, sticky under the header. Find in doc: Ctrl/Cmd+F or the search button opens a find bar with highlights, a count and next/prev (`client/src/find.js`, ProseMirror decorations).
- Download menu (.docx/.md/.html): a popover on desktop, inside the ⋯ sheet on phones. It uses `api.exportUrl`.
- Phone (≤760px):
  - Tab bar (My docs / raised centre New / Shared with a count badge).
  - A compact sticky doc title bar (back, tap-to-rename title, save status, ⋯ actions sheet with Share, Find, Download as, Delete). The app top bar is hidden in a doc.
  - The formatting toolbar is fixed at the bottom and rides above the keyboard (visualViewport sets `--kb`). It scrolls horizontally.
  - Share and actions open as bottom sheets with a backdrop and grip. Role chips (radiogroup) replace the select.
  - 44px targets, 16px inputs, safe-area padding, dvh units, `touch-action: manipulation`, `:active` states, no horizontal overflow.
- Desktop: sticky top bar, doc bar and toolbar/find bar. ProseMirror `scrollMargin` keeps the caret clear of the sticky bars.
- Dark mode via `prefers-color-scheme`, including an `--accent-text` token for contrast.
- PWA: `client/public/manifest.webmanifest`, icon.svg, icon-192/512, apple-touch-icon, theme-color metas, viewport-fit=cover.
- e2e (8 passing):
  - create/format/persist
  - import with preview
  - share/403
  - search + find
  - download + card preview/shared marker
  - phone: tab bar, actions sheet, share sheet with role chips, 16px input, no overflow
  - sticky toolbar after scrolling, desktop and phone
- API tests: 8 passing. CI green.

## WIP on the branch (built, not wired in)
- `client/src/errors.jsx`: `ErrorScreen` (kinds not-found, doc-not-found, no-access, offline, server, rate-limited, crash, new-version; Try again / Back to documents; collapsible technical details with the request id), an `ErrorBoundary` class, `kindFor(err)`, `isChunkError`, `useOnline`.
- `client/src/api.js`:
  - network failures throw `ApiError(0, …)`
  - errors carry `requestId`
  - a 401 on a non-auth route dispatches the `session-expired` window event (nothing listens yet)
  - 429 gets a friendly message
- `main.jsx` wraps App in `ErrorBoundary`. New icons: offline, alert, clock, refresh.

## Remaining (in priority order)
1. Wire up the error screens (no blank screens):
   - App: listen for `session-expired`, then `setUser(null)` and show the note "Your session expired. Sign in again to continue." on Login.
   - Show `<ErrorScreen kind="not-found">` for unknown hashes (not `#/`, `''` or `#/doc/:id`) and when `location.pathname !== '/'`.
   - When `listDocs` fails, show `ErrorScreen` (kindFor) with Retry instead of a toast.
   - Add `window` `error` / `unhandledrejection` handlers that show a toast. Listen for `vite:preloadError`, then show the new-version screen.
   - Show an offline banner using `useOnline`.
   - DocPage: replace the inline error panel with `<ErrorScreen kind={kindFor(error)} error={error} onRetry={reload}>`.
   - Wrap `<Editor>` in `<ErrorBoundary compact>`.
   - On `window` `online`, call `flush()`.
   - Update e2e: the 403 heading changes from "Access denied" to "This document hasn't been shared with you".
2. Add CSS for `.error-screen`, `.error-art`, `.error-title`, `.error-text`, `.error-actions`, `.error-detail` (centred, max-width 480, works at 390px and in dark mode), plus an offline banner.
3. index.html boot fallback with no inline script (CSP forbids it). Put a static `<div class="boot">` inside `#root`, which React replaces. Add an inline `<style>` (allowed) that reveals a "Ajaia Docs didn't load. Reload" message after an ~8s animation-delay. Also add a `<noscript>` message. Light and dark.
4. e2e for errors:
   - unknown route `/#/nope` shows "Page not found"
   - Carol's 403
   - `page.route('**/api/documents', r => r.fulfill({status: 500, body: '{"error":"x"}'}))` shows the server screen, and Retry recovers
   - `context.setOffline(true)`, then open a doc via the hash, shows the offline screen; then setOffline(false) and Retry
   - assert the body text is not empty
5. Fix the lint issues reported by ajaia-ts-quality:
   - DocPage Toolbar's inner `B` component is created during render: hoist it to module scope.
   - DocPage `flush` is used before it is declared (in `remove`/effects order). Check this.
   - Unused `mobile` param in SharePanel.
   - App: setState inside an effect (`refresh` effect). Restructure it, or disable the rule with a reason.
   - App: irregular whitespace (`&nbsp;` in "Import file" or the curly quotes). Use `{' '}`.
   Then message ajaia-ts-quality: "frontend done".
6. Screenshot audit, then a ranked weak-points list.
   - First-pass findings (already fixed): the phone doc header used two rows plus the app bar (~180px), so it became one compact row; toasts covered the bottom toolbar; owner names were truncated on cards; the share icon looked broken; there was no dark mode; there was no PWA meta.
   - Still to check: dark mode on every screen; the error screens; the upload dialog on phone; find bar on phone; the empty list.
   - Shots: phone + desktop, light + dark. Save the final ones to `docs/screenshots/` (keep the existing names: 1-documents, 2-editor-sharing, 3-shared-with-me, and phone-1/2/3), plus scrolled and error shots. Share 4-6 with `share_file`.
   - Before shots so far are in `/tmp/ajaia-ui-e2e/shots/` (desktop-/phone- home, doc, share, download, scrolled, login).
7. Drive refresh per `~/ajaia-docs/HANDOVER.md` (zip + screenshots).
8. Cleanup: delete `/tmp/ajaia-ui-e2e` (kill any `node server/index.js` on port 3200 first), the worktree's `node_modules`, and `~/ajaia-docs/node_modules` and `dist`.
