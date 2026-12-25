# Knowledge base on Catalyst by Zoho: a help centre that search engines and AI assistants can read

A help centre with articles in Markdown, drafts, versions and search, served as plain HTML by one function on [Catalyst by Zoho](https://catalyst.zoho.com/). Each article has a clean address, a title, a description and structured data, and there is a sitemap and an `llms.txt`.

I work on Catalyst at Zoho. This is my own example, not an official Zoho product.

**About Catalyst by Zoho:** it is an [agent-ready, full-stack cloud](https://catalyst.zoho.com/). One project brings front-end hosting, functions, app hosting, databases, file storage, sign-in, jobs, events and AI services. Coding agents can work with it through [agent skills](https://catalyst.zoho.com/catalyst-agent-skills.html), an [MCP server](https://docs.catalyst.zoho.com/en/ai-toolkit/catalyst-mcp-server/overview/) and a [CLI mode without prompts](https://docs.catalyst.zoho.com/en/ai-toolkit/ni-cli/motivation/).

What it does:

- Readers browse articles by category and search them. No JavaScript is needed.
- Staff write in Markdown, look at a preview, save drafts and publish.
- Every save is a new version. Old versions can be brought back.
- When the address of an article changes, the old address redirects to the new one.

## What is in it

| Part | Catalyst service | Job |
|---|---|---|
| `functions/knowledge_base` | Advanced I/O function, Node.js 24 | Public pages, editor and API |
| `KbVersions` | Data Store | Every saved version. Rows are never changed |
| `KbReleases` | Data Store | Which version is public, one row per change |
| `KbAddresses` | Data Store | Which article an address belongs to |
| `KbArticles` | Data Store | A copy for lists and search |

[markdown-it](https://github.com/markdown-it/markdown-it) turns the Markdown into HTML.

## How it stays right

- **Publishing is one step.** It inserts one row into `KbReleases` that names a version. A version never changes after it is saved. So a reader gets the old version or the new one, never a mix of a new title and an old text.
- **Two editors lose nothing.** An editor sends the version number they started from, and the next number is part of a unique key. The first save gets it. The second person gets 409, keeps their text in the form, and sees the newer version below it to merge.
- **The same goes for publishing.** Two people cannot publish or hide an article over each other without noticing.
- **An address belongs to one article for good.** `slug` is unique in `KbAddresses`. Old addresses redirect with 301 and are never given to another article.
- **Markdown cannot bring in code.** HTML in the text is shown as text. Links work for `http`, `https`, `mailto`, `#` and other articles, and pictures only for `https`. On top of that, the pages carry a Content-Security-Policy header without any script.
- **The lists are a copy.** The article page reads versions and releases directly. The start page, search and sitemap read `KbArticles`, which is written right after. If that write fails, it is tried three more times. If it still fails, the change is saved, but the lists show the old state until somebody opens the article in the editor.

A conditional UPDATE is not a lock; use an insert into a unique column.

## What search engines and AI assistants get

| Address | What |
|---|---|
| `/a/reset-password` | The article as HTML, with title, description, canonical address, and JSON-LD for `Article` and `BreadcrumbList` |
| `/a/reset-password.md` | The same article as Markdown |
| `/c/account` | A category |
| `/sitemap.xml` | All public pages with the time of the last change |
| `/llms.txt` | A list of all articles with descriptions, linked to the Markdown |

Drafts and hidden articles answer 404 and are in none of these lists. The lists are the copy described above, so after hiding something urgent, look at the start page too. Search results and the editor are marked `noindex`.

[`llms.txt`](https://llmstxt.org/) is a proposal, not a standard. Nobody can promise that a search engine or an assistant reads or cites a page.

## Set it up

You need Node.js 22 or later, a Catalyst project, and the Catalyst CLI (`npm install -g zcatalyst-cli`, then `catalyst login`). Or give [PROMPT.md](PROMPT.md) to your coding agent.

### 1. Create the tables

In the console, open **Data Store** and create these tables. Set **Is Unique** when you create the column, because [it cannot be changed later](https://docs.catalyst.zoho.com/en/cloud-scale/help/data-store/columns/).

**KbArticles**

| Column | Type | Unique | Mandatory |
|---|---|---|---|
| `article_key` | Var Char (32) | Yes | Yes |
| `draft_no` | Int | | Yes |
| `draft_title` | Var Char (120) | | Yes |
| `live_state` | Var Char (10) | | Yes |
| `release_no` | Int | | Yes |
| `live_no` | Int | | Yes |
| `live_slug` | Var Char (80) | | Yes |
| `live_title` | Var Char (120) | | Yes |
| `live_description` | Var Char (200) | | Yes |
| `category_name` | Var Char (40) | | Yes |
| `category_slug` | Var Char (80) | | Yes |
| `search_text` | Text | | Yes |
| `updated_at_ms` | BigInt | | Yes |

**KbVersions**

| Column | Type | Unique | Mandatory |
|---|---|---|---|
| `version_key` | Var Char (50) | Yes | Yes |
| `article_key` | Var Char (32) | | Yes |
| `version_no` | Int | | Yes |
| `title` | Var Char (120) | | Yes |
| `slug` | Var Char (80) | | Yes |
| `category` | Var Char (40) | | Yes |
| `description` | Var Char (200) | | Yes |
| `body_text` | Text | | Yes |
| `saved_by` | Var Char (30) | | Yes |
| `saved_at_ms` | BigInt | | Yes |
| `save_token` | Var Char (32) | | Yes |

**KbReleases**

| Column | Type | Unique | Mandatory |
|---|---|---|---|
| `release_key` | Var Char (50) | Yes | Yes |
| `article_key` | Var Char (32) | | Yes |
| `release_no` | Int | | Yes |
| `version_no` | Int | | Yes |
| `released_by` | Var Char (30) | | Yes |
| `released_at_ms` | BigInt | | Yes |
| `release_token` | Var Char (32) | | Yes |

**KbAddresses**

| Column | Type | Unique | Mandatory |
|---|---|---|---|
| `slug` | Var Char (80) | Yes | Yes |
| `article_key` | Var Char (32) | | Yes |
| `claimed_at_ms` | BigInt | | Yes |

Without the unique columns, one editor can save over another, and two articles can get the same address.

New tables let the `App User` role read them, drafts included. Open [Scopes & Permissions](https://docs.catalyst.zoho.com/en/cloud-scale/help/data-store/scopes-and-permissions/) for all four and clear every permission of `App User`. Only the function needs them.

### 2. Make the staff keys and the settings

```bash
cp functions/knowledge_base/catalyst-config.example.json functions/knowledge_base/catalyst-config.json
node scripts/new-key.js anna
```

Run the script once per editor. Give each person their key, and put the printed entries into the config, separated by commas. Only hashes are stored there. Git ignores this file.

| Variable | Meaning |
|---|---|
| `KB_SITE_URL` | The public address of the function, without a slash at the end. Used in canonical addresses, the sitemap and links |
| `KB_SITE_NAME` | Name of the help centre |
| `KB_SITE_TEXT` | One sentence about it |
| `KB_STAFF_KEYS` | `anna:HASH,ben:HASH`. The name is stored with each version and release |

To take a key away, remove its entry and deploy again. A deploy replaces all variables of the function with the ones in this file.

### 3. Deploy

The project ID is in the [General settings](https://docs.catalyst.zoho.com/en/getting-started/set-up-a-catalyst-project/general-settings/) of your project, and the org ID is part of the [console URL](https://docs.catalyst.zoho.com/en/getting-started/catalyst-organizations/).

```bash
catalyst init --org YOUR_ORG_ID -p YOUR_PROJECT_ID -ni
npm run setup
npm test
catalyst deploy --only functions:knowledge_base
```

Check afterwards that the content of `catalyst.json` is unchanged. The deploy prints the address of the function. If it is not the one in `KB_SITE_URL`, correct the setting and deploy again. The printed address is the public start page. Add `/staff` to it for the editor.

### 4. Tell search engines

Submit `KB_SITE_URL/sitemap.xml` in the webmaster tools of the search engine. Crawlers look for `robots.txt` and `llms.txt` only at the top of a domain. This function lives below `/server/knowledge_base`, so nothing finds them there by itself: link to the `llms.txt` from your main site.

## Writing articles

- The text starts below the title. `#` becomes a second-level heading, because the title is the first.
- Link to another article with `[Reset your password](/a/reset-password)`, to a category with `/c/account`.
- Put the answer into the first sentence, and say in the description what the article answers. Search results and assistants often show just that.

By this app's own limits, a text has at most 9,600 characters, a title 120 and a description 200. Together they fit into the column for the search.

## API

```bash
KB=https://YOUR-PROJECT-DOMAIN/server/knowledge_base
KEY=your-staff-key

curl "$KB/a/reset-password.md"
curl "$KB/search?q=password"

curl -X POST "$KB/staff/articles" -H "x-staff-key: $KEY" -H 'Content-Type: application/json' \
  -d '{"title":"Reset your password","category":"Account","description":"How to get a new password.","body":"Open **Sign in**."}'
curl -X POST "$KB/staff/articles/ARTICLE_ID/publish" -H "x-staff-key: $KEY" -H 'Content-Type: application/json' \
  -d '{"version":1,"release":0}'
```

All routes below need the `x-staff-key` header.

| Route | What |
|---|---|
| `GET /staff/articles`, `POST /staff/articles` | List with drafts, new article |
| `GET /staff/articles/ID` | Newest version, `release` number and list of versions |
| `GET /staff/articles/ID/versions/N` | One version |
| `POST /staff/articles/ID/versions` | Save. Body: the article and `base`, the version you started from. 409 if there is a newer one |
| `POST /staff/articles/ID/restore` | `{"from":2,"base":5}` copies version 2 into a new version 6 |
| `POST /staff/articles/ID/publish` | `{"version","release"}`. `release` is the number you saw last |
| `POST /staff/articles/ID/hide` | `{"release"}`. Readers get 404 |
| `POST /staff/preview` | `{"body"}` returns the HTML |

## Things that can catch you out

- **Every key can do everything**, publishing included.
- **There is no delete.** Hide an article instead. Old versions stay in the table, so remove the rows by hand if a text must really go.
- **Search is simple.** It finds articles that contain all words, up to four, and shows up to 30. Parts of words count, spelling mistakes do not.
- **The lists read all public articles on each request.** That is fine for some hundreds of articles. For more, keep the finished pages in a cache.
- **By default, a SELECT returns up to 300 rows.** The lists read in pages. The editor shows the newest 300 versions of an article.
- **The Markdown address gives the text as it was written.** Links in it are not checked, and HTML in it stays as text in the file. A program that shows it as HTML must clean it. The HTML page is already clean.
- **Pictures come from other sites.** The function does not store them, and the other site sees who loads them.
- **Catalyst keeps an access log** with the network address, path and time of each request.
- **Use Node.js 22 or later on your own machine too.** On Node.js 20, `npm install @zcatalyst/auth` without a version installed 0.0.4 instead of 1.0.1, with no error. The versions here are pinned for that reason.

## When not to use this

- You need editors with different rights, or sign-in with your company's identity provider. Use Catalyst Authentication for that.
- You need private articles for signed-in customers. Everything published here is public.
- Your texts live in Git already. Then a static site generator is simpler.

## Status

Tested on 25 December 2026. [RESULTS.md](RESULTS.md) has the details.

- **Live, in the Development environment (India data centre):** drafts, publishing, hiding, restore, changed addresses, search, sitemap, `llms.txt`, JSON-LD, ETag, wrong keys, bad input, hostile Markdown, and 20 overlapping saves, publishes and claims of one address. The public pages were opened in a browser.
- **Only locally:** 25 automated tests on Node.js 24 with the real `@zcatalyst` packages and markdown-it against a small stand-in for Data Store. The editor page was used in a browser against the same stand-in.
- **Not tested:** the editor page in a browser on a live project, more than 300 articles live, the Production environment, and whether a search engine or an assistant reads the pages.

## Limits

Limits of Catalyst itself that this repo mentions are defaults or what one test project showed, not fixed ceilings. Catalyst support can raise soft limits on request: write to support@zohocatalyst.com with your project, the limit and the number you need. See [Catalyst limits and how to raise them](https://github.com/srinathpasupathi/catalyst-examples/blob/main/limits.md).

## Related examples

- [catalyst-appointment-booking](https://github.com/srinathpasupathi/catalyst-appointment-booking): take bookings without double booking
- [catalyst-event-tickets](https://github.com/srinathpasupathi/catalyst-event-tickets): register people for an event and check QR tickets at the door
- [catalyst-expense-approvals](https://github.com/srinathpasupathi/catalyst-expense-approvals): submit, approve and reject expenses with an audit trail
- [catalyst-feedback-board](https://github.com/srinathpasupathi/catalyst-feedback-board): collect ideas and votes from visitors

All examples, sorted by what you want to build: [catalyst-examples](https://github.com/srinathpasupathi/catalyst-examples).

## License

MIT
