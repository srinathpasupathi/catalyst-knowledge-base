# The prompt

Open this folder in Claude Code, Codex or Cursor and paste this:

```text
Set up this repo in my own Catalyst project. Read README.md and AGENTS.md first.

1. Check that Node.js is 22 or later, the Catalyst CLI is installed and I'm logged in. If not, tell me what to run and wait.
2. Show me my Catalyst projects and ask which one to use. Don't pick one for me.
3. Run `catalyst init` for that project. Keep the existing catalyst.json and functions folder.
4. Create the KbArticles, KbVersions, KbReleases and KbAddresses tables from the README, with the exact
   column names and types. The unique columns must be unique from the start.
   Clear every permission of App User on all four.
   If you can't create tables, give me the steps for the console and wait.
5. Ask me for the name of the help centre, one sentence about it, and the first names of the editors.
6. Copy functions/knowledge_base/catalyst-config.example.json to catalyst-config.json in the same folder and fill it in.
   Tell me to run `node scripts/new-key.js NAME` for each editor and to put the printed entries into
   KB_STAFF_KEYS myself, so the keys don't end up in this chat.
7. Run `npm run setup` and `npm test`. Stop if a test fails.
8. Show me what will be deployed and ask me. Then deploy knowledge_base. If the printed address differs
   from KB_SITE_URL, correct it and deploy again.
9. Let me write an article in the editor. Check that its address answers 404 before I publish and 200 after.
   Open the article in two windows, save in both, and check that the second one gets a message.
   Change the address, publish, and check that the old address redirects.
10. Show me /sitemap.xml and /llms.txt, and tell me where to submit the sitemap.

Don't allow HTML in the Markdown, and don't change how versions and releases are saved in lib/articles.js.
```
