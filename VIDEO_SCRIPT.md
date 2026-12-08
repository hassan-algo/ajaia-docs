# Video script (about 4 minutes)

Before recording: open https://ajaia-docs-eta-six.vercel.app in a fresh window, signed out. Have `samples/sample.md` ready to upload. Optionally open the GitHub repo in a second tab.

## 0:00-0:20 Intro
"Hi, I'm Hassan. This is Ajaia Docs, a lightweight Google-Docs-style editor with file import and sharing. It's live on Vercel with a hosted Postgres. I'll show the main flow, then the decisions and how I used AI."

## 0:20-1:20 Create, edit, persist
1. Click **Alice Owner** on the sign-in screen. "Mock login over seeded accounts, as the brief allows."
2. Point at **My documents** and **Shared with me**.
3. Click **+ New document**. Click the title and rename it to "Q1 plan".
4. In the editor: click **H1** and type "Q1 plan"; press Enter. Type a line, select a word and click **B**, then **I**, then **U**. Click **• List** and add two items, then **1. List**.
5. Point at the **"All changes saved"** status. "Autosave is debounced; Cmd+S saves immediately; you're warned before leaving with unsaved changes."
6. **Reload the page.** "Everything is persisted in Postgres."

## 1:20-1:50 Import
1. Click the back arrow, then **Import file**, and pick `sample.md`. "Supported types are .txt, .md and .docx up to 1 MB, as stated next to the button."
2. Show that the headings and lists came through as rich text in a **new** editable document.
3. Optional: try a .png and show the "Unsupported file type" toast.

## 1:50-2:50 Sharing
1. Open "Q1 plan". In the **Share** panel, type `nobody@demo.com` and click **Add person**. Show the clear error.
2. Type `bob@demo.com`, leave **Can edit**, and click **Add person**.
3. Switch the user menu (top right) to **Bob**. "Q1 plan" is under **Shared with me**, with the owner shown. Open it, type a word, and it saves.
4. Switch to **Carol** and paste the document URL. Show **Access denied**. "The server returns 403; every document route goes through one access check."

## 2:50-3:30 Decisions and what I cut
- "I prioritised a reliable core loop, sharing that the server actually enforces, and persistence that survives redeploys, over breadth."
- "Documents are stored as sanitised HTML: imports produce HTML naturally, and server-side sanitising protects against XSS. I also added a CSP, signed httpOnly cookies, zod validation and rate limits."
- "I cut real-time co-editing, version history and real auth. Next would be Yjs collaboration, then history and export."
- "Hosting: Render needed a card even for free Postgres, so I moved to Vercel plus Neon, both free. The Express app runs as one serverless function."

## 3:30-4:00 AI workflow and testing
- "I directed Claude Code agents: they scaffolded the API, editor and tests, and I reviewed and steered them. I rejected TypeScript for the time box, kept 403 because the brief asks for it, and we caught a production crash in the Vercel logs: an ESM/CommonJS dependency issue that the first fix didn't solve, so I pinned the dependency instead."
- "There are 6 API tests, including the 403-versus-shared-user case, and 3 Playwright end-to-end tests that I ran against this live URL. CI runs them against a real Postgres. Thanks!"
