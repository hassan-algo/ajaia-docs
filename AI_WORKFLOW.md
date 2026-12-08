# AI workflow

## Tools

- **Claude Code agents, directed by Hassan** through his assistant setup ("Chief"). A builder agent wrote the code, tests and docs. A separate design-research agent supplied a UI taste digest (design tokens from Notion's design system, Vercel's web interface guidelines). A browser agent and the builder handled the Render and Vercel dashboards in Hassan's own signed-in Chrome.
- Hassan set the scope, priorities and constraints: $0 hosting, no card, a time box, and asks such as "use Playwright", "best practices and security", "Vercel + Supabase". He also handled the steps only a human can do: GitHub/Render sign-in and the Vercel 2FA code.

## Where AI sped things up

- Scaffolding the Express API, the TipTap editor and the access-control layer in one pass, with tests written alongside. All 6 API tests passed on the first full run.
- Writing the Playwright suite and the screenshot script, and running them against both local and live builds.
- Diagnosing the production crash from the Vercel runtime logs within minutes (see below).
- Drafting the README, ARCHITECTURE and this file from the actual code and test output.

## What AI output was changed or rejected (real examples from this build)

1. **TypeScript strict + ESLint/Prettier (suggested): deferred first, then done.** Early on it would have cost 30-45 minutes before the core loop worked, so I kept plain JS with behaviour pinned by tests. Once the core was solid, the server, the Vercel function and the tests moved to strict TypeScript (request bodies typed from the same zod schemas that validate them), with ESLint and Prettier, and CI now runs typecheck, lint and format check before the tests. The React client is still JSX: converting it was the lowest-value step left, so I skipped it for the time box.
2. **"Return 404 instead of 403 for documents you can't access" (suggested security practice): not taken.** The brief explicitly asks for 403 on access denied. Unknown ids still return 404, and the README notes the trade-off.
3. **Render Blueprint deploy (first AI plan): abandoned.** Render asked for a card, even for a single free Postgres. The plan moved to Vercel Hobby + Neon free (no card). The Express app needed only a small serverless wrapper (`api/index.ts`), and schema setup was already idempotent.
4. **Production crash found by checking, not assumed fixed.** The first Vercel deploy failed with `ERR_REQUIRE_ESM`: sanitize-html (CommonJS) requires htmlparser2 12, which is ESM-only, and Vercel's runtime blocks `require(esm)`. The first fix attempt (pinning Node 22) **did not work**, as the logs showed. The real fix was an npm `overrides` pin to htmlparser2 9 (CommonJS). It was verified locally with `--no-experimental-require-module`, then on the live URL.
5. **UI ambiguity caught by Playwright:** the doc header and the share panel both had a "Share" button. Playwright's strict mode flagged it, and users would have been confused too, so the panel's button became "Add person".
6. **Design digest: partly adopted.** I took the warm neutral palette, a single deep-blue accent, hairline borders, focus rings, reduced-motion support and status text paired with an icon. I skipped an icon library (text labels are clearer here and add no dependency) and collaborator cursors (no real-time editing in scope).
7. **Search on pg-mem.** The first version used `ILIKE` with escaped wildcards, which the in-memory test database did not honour. Rather than accept a test that only passes on real Postgres, I switched to a literal `strpos(lower(..))` match, so `%` and `_` are plain text, and registered `strpos` in the test DB.
8. **Exported Word files checked by round-trip.** Each .docx export is converted back to HTML with mammoth, and the headings, bold and lists come back intact.
9. **Function region.** Vercel first ran the function in Mumbai, while the database is in Washington. I pinned functions to `iad1` next to the DB to avoid cross-world round trips on every query.

## How correctness was verified

- `npm test`: 14 API tests (node:test with pg-mem). They cover auth (401, forged cookie), the **403 vs shared-user 200** path, view-only and revoke, validation, XSS sanitising, .md/.txt/.docx import with 413/415/422 errors, export, versioned saves with 409 conflicts, presence, and delete (owner 200, others 403, gone 404, a shared user removing it from their list).
- `npm run test:e2e`: E2E_COUNT Playwright tests, run locally and in CI (see the README for the list). An earlier run against the live URL left test documents in the demo accounts; I deleted them through the app's API, and the suite now runs only against local or CI servers.
- CI on GitHub Actions runs both suites, with e2e against a real Postgres 16.
- Live checks: `/healthz`, CSP and HSTS headers present, and the seeded welcome document survived several redeploys (it was created on the first deploy).
- Manual screenshot review at desktop and phone width.
