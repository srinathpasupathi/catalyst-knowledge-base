# Notes for coding agents

Catalyst by Zoho is an agent-ready, full-stack cloud. This example uses only some of its services. Before you add a feature, look at the [list of services](https://github.com/srinathpasupathi/catalyst-examples/blob/main/guides/what-is-catalyst-by-zoho.md) and pick the one that fits.

## Layout

- `functions/knowledge_base/index.js`: routes, staff keys, headers (Advanced I/O, `(req, res)`).
- `functions/knowledge_base/lib/articles.js`: the rules. No SDK calls.
- `functions/knowledge_base/lib/store.js`: the only file that uses the Catalyst SDK or builds ZCQL.
- `functions/knowledge_base/lib/pages.js`: the public pages, sitemap, `llms.txt` and JSON-LD.
- `functions/knowledge_base/lib/markdown.js`: Markdown to HTML, with the lists of allowed links and pictures.
- `functions/knowledge_base/lib/input.js`: input checks.
- `functions/knowledge_base/public/staff.html`: the editor. No build step.
- `test/fake-catalyst.js`: stand-in for Data Store below the real SDK. It reads the tables from README.md. If you write a new kind of query, teach it that query.
- `test/preview.js`: serves the app with the stand-in and made-up articles.

## Commands

- `npm run setup` installs the function. `npm test` runs all tests. `node test/preview.js` starts the preview.
- `node scripts/new-key.js NAME` makes a staff key. Do not print or commit real keys.
- `catalyst deploy --only functions:knowledge_base` deploys. Ask the user first.

## Catalyst rules this code relies on

- Use the `@zcatalyst/*` packages, not the older `zcatalyst-sdk-node`.
- `@zcatalyst/*` 1.x needs Node.js 22 or later. On Node.js 20, an unpinned install silently gives you 0.0.4. Keep the exact versions.
- Always pass the scope to `zcAuth.init`, and always pass the app to the service class, so calls run with the scope you chose.
- The SDK sends a JSON request again after a broken connection, writes included.
- SDK errors are plain objects. Log `code` and `statusCode`, never the whole error: it can contain request headers.
- BigInt and Int columns come back as strings. `store.js` converts them.
- ZCQL returns rows wrapped as `{ TableName: { ... } }`. By default, a SELECT returns up to 300 rows and takes five conditions.
- `LIKE` uses `*`, not `%`.
- An `Authorization: Bearer` header does not reach the function. That is why staff send `x-staff-key`.

## Do not change

- Rows in `KbVersions` and `KbReleases` are only inserted, never updated.
- Publishing is the insert into `KbReleases`. Do not split it into several writes that a reader can see.
- `article:number` must stay unique in both tables. A conditional UPDATE is not a lock; use an insert into a unique column.
- Do not trust a duplicate error by itself. Read the row and compare the token: it may be your own, sent twice.
- The article page must not read `KbArticles`. That table is a copy that can lag behind.
- Keep the second look in `refresh()`, and the pauses in `refreshLater()`. The first repairs the copy when two changes overlap, the second when a write fails.
- Never remove rows from `KbAddresses`: old links would break or lead to another article.
- Keep `html: false` in markdown-it, and keep the lists of allowed links and pictures.
- Keep `<` escaped in the JSON-LD, and put all other text through `esc()`.
- Take the site address from `KB_SITE_URL`, never from the request.
- In the editor, put text in with `textContent`, and show the preview only in the frame with the empty `sandbox` attribute. There can be only one `<script>` and one `<style>` block there, because the header allows them by hash.
- 9,600 characters per text, 4 search words and 30 results are limits of this app, not of Catalyst. The text limit leaves room for the title and the description in `search_text`.

## Limits

- **Catalyst limits are defaults.** Do not tell the user that a limit makes something impossible. Catalyst support can raise soft limits on request (support@zohocatalyst.com). [Details](https://github.com/srinathpasupathi/catalyst-examples/blob/main/limits.md).
