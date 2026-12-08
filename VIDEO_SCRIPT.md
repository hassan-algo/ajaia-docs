# Video script (about 4 minutes)

Before recording: open https://ajaia-docs-eta-six.vercel.app in two browser windows, signed out: a normal window (Alice) and a private window (Bob), side by side. Have `samples/sample.md` ready to upload. Optionally open the GitHub repo in a third tab.

## 0:00-0:20 Intro

"Hi, I'm Hassan. This is Ajaia Docs, a lightweight Google-Docs-style editor with file import and sharing. It's live on Vercel with a hosted Postgres. I'll show the main flow, then the decisions and how I used AI."

## 0:20-1:10 Create, edit, persist (Alice window)

1. Click **Alice Owner** on the sign-in screen. "Mock login over seeded accounts, as the brief allows."
2. Click **+ New document**. Click the title and rename it to "Q1 plan".
3. In the editor: click **H1** and type "Q1 plan"; press Enter. Type a line, select a word and click **B**, then **I**, then **U**. Click **• List** and add two items.
4. Point at the **"All changes saved"** status. "Autosave is debounced; Cmd+S saves now; you're warned before leaving with unsaved changes."
5. **Reload the page.** "Everything is kept in Postgres."

## 1:10-1:40 Import

1. Click the back arrow, then **Import file**, and pick `sample.md`. "It takes .txt, .md and .docx up to 1 MB, as it says next to the button."
2. Show that the headings and lists came through as rich text in a **new** editable document.

## 1:40-2:50 Sharing between Alice and Bob

1. Open "Q1 plan". In the **Share** panel, type `nobody@demo.com` and click **Add person**. Show the clear error.
2. Type `bob@demo.com`, leave **Can edit**, and click **Add person**.
3. In the **Bob window**, click **Bob Collaborator**. "Bob's list mixes his own docs with docs shared with him, newest first." Point at "Q1 plan" with its **Shared by Alice Owner** badge and **Can edit**.
4. Click the filters: **All**, **Owned by me**, **Shared with me**. "Search works across both."
5. Bob opens "Q1 plan" and types a line. In the **Alice window**, open "Q1 plan": "Alice sees that Bob is editing, and his saved change shows up within a few seconds. If both edit the same thing, nothing is lost: a banner lets you keep yours, use theirs or copy yours to a new doc."
6. In the Bob window, switch the user (top right) to **Carol** and paste the document URL. Show **Access denied**. "The server returns 403; every document route goes through one access check."

## 2:50-3:15 Delete with Undo (Alice window)

1. Go back to the list. Open the **⋯** menu on the imported sample doc and click **Delete**. Confirm in the dialog.
2. Click **Undo** in the toast. "The document comes back. The delete is only sent after about 5 seconds, so Undo is safe. Only the owner can delete; someone it's shared with gets **Remove from my list** instead."

## 3:15-3:50 Decisions and what I cut

- "I put a reliable core loop, sharing the server really enforces, and storage that survives redeploys ahead of more features."
- "Documents are stored as cleaned HTML: imports produce HTML anyway, and cleaning it on the server protects against XSS. There is also a CSP, signed httpOnly cookies, zod validation and rate limits."
- "I cut live keystroke co-editing, version history and real sign-in. Next would be Yjs for live editing, then history."
- "Hosting: Render needed a card even for free Postgres, so I moved to Vercel plus Neon, both free. The Express app runs as one serverless function."

## 3:50-4:20 AI workflow and testing

- "I directed Claude Code agents: they wrote the API, editor and tests, and I reviewed and steered them. I kept 403 because the brief asks for it, and we caught a production crash in the Vercel logs: a dependency problem the first fix didn't solve, so I pinned the dependency."
- "There are 14 API tests, including the 403-versus-shared-user case, and 29 Playwright end-to-end tests, including Alice and Bob in two browsers and phone layouts. CI runs them on every push against a real Postgres. Thanks!"
