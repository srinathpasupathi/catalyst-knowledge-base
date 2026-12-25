# Test results

Measured on 25 December 2026 in the Development environment of a Catalyst project, India data centre. These are observations from one morning, not guarantees.

| | |
|---|---|
| Function | Advanced I/O, `node24` |
| Packages | auth 1.0.1, datastore 1.0.0, markdown-it as in the lock file |
| Tables | As in the README. Every `App User` permission was cleared, and read back as empty on all four |
| Articles | Made up |

For the race tests, a test-only entry file sat beside the unchanged code. It started all calls together inside one function, so that they really overlapped. It is not in this repo.

## What the live tests changed

- **The end of a very long article could not be found.** Title, description and text together did not fit into the search column. A text now has at most 9,600 characters, so everything fits. Searched again with the longest title, description and text: the last word was found.
- **Lists after a failed write.** The copy for the lists is now written again after an error, up to three times.
- **`llms.txt` and the Markdown address.** A title, category or description with Markdown or HTML in it is now plain text there.

## Addresses and headers

```bash
KB=https://YOUR-PROJECT-DOMAIN/server/knowledge_base
curl -i "$KB/a/brew-tea"
curl -i "$KB/a/brew-tea" -H 'If-None-Match: "THE_ETAG"'
curl -i "$KB/a/brew-tea.md"
curl -i "$KB/sitemap.xml"
curl -i "$KB/llms.txt"
```

| Test | Answer |
|---|---|
| `/a/brew-tea.md`, `/sitemap.xml`, `/llms.txt` | 200, with `text/markdown`, `application/xml` and `text/plain` |
| `X-Robots-Tag` | None on articles, start page, sitemap and `llms.txt`, also for a request that names itself a bot. `noindex` on the Markdown and the editor, as set by this app |
| ETag | Arrives as a weak one (`W/"..."`) on compressed answers. Sent back, it gave 304 with an empty body. Another value gave 200 |
| Old address after a change | 301, `Location: /server/knowledge_base/a/make-tea`, `Cache-Control: no-cache`. The same for `.md` |
| Going back to the first address | The first one gave 200, the second one 301 |
| `/robots.txt` at the top of the project domain | 400 from Catalyst |
| Content-Security-Policy | Arrived unchanged |

## Who sees what

| State | Start page, category, search, sitemap, `llms.txt` | Address and `.md` |
|---|---|---|
| Draft | Not there | 404 |
| Published | There | 200 |
| Published, with a newer draft | Nothing of the draft | The published version. The new address gave 404 |
| Hidden | Not there | 404 |

All nine staff routes gave 401 without a key, with a wrong key, and with a right key plus one character (27 calls). With a right key they worked, and the version list named the right editor.

## Many at once

Answers with 429 came from a limit on requests at the same time. They changed nothing.

| Test | Runs | Result |
|---|---|---|
| 20 saves from the same version | 10 | Each time 1 saved and 19 got 409. The stored version was whole, and the list showed it |
| 20 editors who each add a line, reload after a 409 and save again | 2 | After 20 rounds, 20 of 20 lines were there, in 21 versions |
| 20 publishes of three different versions, with 15 readers at the same time | 10 | Each time 1 published. In one run 4 calls got 429, the others 409. 150 pages read, none mixed two versions. Start page and article agreed afterwards |
| 20 articles that want the same address | 10 | Each time 1 got it. The sitemap had the address once |
| 10 publish and 10 hide the same article | 8 | Each time 1 counted. It was always a hide here, and the article was then gone from the start page, sitemap and `llms.txt` |
| 20 saves over HTTP from outside | 6 | Each time 1 saved, 13 to 15 got 409 and 4 to 6 got 429 |

## Versions

| Test | Answer |
|---|---|
| Restore version 1 when version 3 is the newest | 201, a new version 4 with the old text. Version 3 stayed public, version 2 stayed readable |
| Restore from an old state, or a version that does not exist | 409, 404 |
| Publish on the address of another article | 409 `address_taken` |

## Text

| Test | Answer |
|---|---|
| A Chinese text of 9,997 characters and one of 5,000 emoji, before the limit was lowered | Stored and read back unchanged |
| Search near the start and the end of a long text, in capital letters, with four words | Found |
| `GRÜNER`, `gruner`, and `ü` typed as two characters | All found `Grüner Tee` |
| Empty search, quotes, `*`, `%`, a backslash, 500 letters, HTML | 200, no error and no HTML from the input |
| Eight kinds of bad input; broken JSON; 90 kB | 400; 400; 413 |

## Hostile content

An article with `</script><script>` in title, category and description, and with script tags, event handlers, `javascript:` and `data:` links, `//` links and an `http:` picture in the text:

- Read with an HTML parser, the page had one `script` element, the JSON-LD. No element had an event handler, and only the two `https` addresses were left as outside links.
- The JSON-LD parsed as `Article` and `BreadcrumbList`, with the exact title.
- `sitemap.xml` parsed as XML, with only `https` addresses.
- In `llms.txt` and at the start of the Markdown, the brackets were escaped. The text of the article in the Markdown is as written.

## Pages

The live article, search and start page were opened in a browser, without console messages or sideways scrolling. The article was checked at 375 px in light and at 1280 px in dark, the search at 375 px in dark, and the start page at 1280 px in light.

The editor was used in a browser against the local stand-in only: open, a conflict with another editor, merge, preview, publish, restore and hide. The API calls behind it were tested live.

## Not tested

- The editor page in a browser on the live project.
- Lists with more than 300 articles, live.
- A write to the lists that fails, live. Two failures in a row were tested locally.
- The Production environment, other data centres, and a real search engine or assistant.
