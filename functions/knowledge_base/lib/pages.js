'use strict';
// The public pages as plain HTML, readable without JavaScript.
const { createHash } = require('node:crypto');
const { createRenderer } = require('./markdown');

const CSS = `
  :root { color-scheme: light dark; --line: #8886; --soft: #8882; --accent: light-dark(#0b57a4, #8cc2ff); }
  * { box-sizing: border-box; }
  body { font: 17px/1.6 system-ui, sans-serif; max-width: 46rem; margin: 0 auto; padding: 1.2rem 1rem 3rem; overflow-wrap: anywhere; }
  a { color: var(--accent); } header { border-bottom: 1px solid var(--line); padding-bottom: 1rem; margin-bottom: 1.2rem; }
  header > a { font-weight: 700; text-decoration: none; } h1 { line-height: 1.25; margin: .6rem 0; } h2 { margin: 1.6rem 0 .4rem; }
  form { display: flex; gap: .5rem; margin-top: .7rem; } input { font: inherit; flex: 1; min-width: 0; padding: .45rem .6rem; } button { font: inherit; padding: .45rem 1rem; }
  pre { background: var(--soft); padding: .8rem; border-radius: 8px; overflow-x: auto; } code { font-size: .92em; } img { max-width: 100%; height: auto; }
  table { display: block; overflow-x: auto; border-collapse: collapse; } td, th { border: 1px solid var(--line); padding: .3rem .6rem; text-align: left; overflow-wrap: normal; }
  blockquote { margin: 1rem 0; padding-left: 1rem; border-left: 3px solid var(--line); } small, .lead { opacity: .85; } li { margin: .35rem 0; }
`;
const CSP = `default-src 'none'; style-src 'sha256-${createHash('sha256').update(CSS).digest('base64')}'; img-src https:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// One line of text for Markdown. A title or description cannot bring in a link or HTML.
const plain = (text) => text.replace(/[\\[\]()<>*_`]/g, '\\$&');

// site: { url, base, name, text }. url is absolute, base is its path.
function createPages(site) {
  const render = createRenderer(site.base);
  const address = (slug) => `${site.url}/a/${slug}`;

  function shell({ title, description, canonical, main, data, search = '' }) {
    // < is written as an escape, so the text can never close the script element.
    const json = data ? `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>\n` : '';
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">` : '<meta name="robots" content="noindex">'}
${json}<style>${CSS}</style>
</head>
<body>
<header>
<a href="${esc(site.base || '/')}">${esc(site.name)}</a>
<form action="${esc(site.base)}/search" role="search"><input name="q" type="search" maxlength="100" aria-label="Search the articles" value="${esc(search)}"><button>Search</button></form>
</header>
<main>
${main}
</main>
</body>
</html>
`;
  }
  const items = (cards) => `<ul>\n${cards.map((c) => `<li><a href="${esc(`${site.base}/a/${c.slug}`)}">${esc(c.title)}</a><br><small>${esc(c.description)}</small></li>`).join('\n')}\n</ul>`;
  function groups(cards) {
    const all = new Map();
    for (const c of cards) all.set(c.categorySlug, [...(all.get(c.categorySlug) || []), c]);
    return [...all.values()];
  }

  return {
    home(cards) {
      const main = groups(cards).map((g) => `<h2><a href="${esc(`${site.base}/c/${g[0].categorySlug}`)}">${esc(g[0].category)}</a></h2>\n${items(g)}`).join('\n');
      return shell({
        title: site.name, description: site.text, canonical: site.url,
        main: `<h1>${esc(site.name)}</h1>\n<p class="lead">${esc(site.text)}</p>\n${main || '<p>There are no articles yet.</p>'}`,
        data: { '@context': 'https://schema.org', '@type': 'WebSite', name: site.name, description: site.text, url: site.url },
      });
    },
    category(cards) {
      const { category, categorySlug } = cards[0];
      return shell({ title: `${category} | ${site.name}`, description: `Articles about ${category}`, canonical: `${site.url}/c/${categorySlug}`, main: `<h1>${esc(category)}</h1>\n${items(cards)}` });
    },
    search(q, cards) {
      const found = cards.length ? items(cards) : `<p>${q ? 'Nothing found. Try fewer or shorter words.' : 'Type a word to search for.'}</p>`;
      return shell({ title: `Search | ${site.name}`, description: 'Search the articles', main: `<h1>Search</h1>\n${found}`, search: q });
    },
    notFound: () => shell({ title: `Not found | ${site.name}`, description: 'This page does not exist', main: '<h1>Not found</h1>\n<p>This page does not exist. Search for a word, or go to the start page.</p>' }),
    article(a) {
      const url = address(a.slug);
      const day = a.updatedAt.slice(0, 10);
      return shell({
        title: `${a.title} | ${site.name}`, description: a.description, canonical: url,
        main: `<article>
<p><small><a href="${esc(`${site.base}/c/${a.categorySlug}`)}">${esc(a.category)}</a></small></p>
<h1>${esc(a.title)}</h1>
<p class="lead">${esc(a.description)}</p>
${render(a.body)}
<p><small>Updated <time datetime="${a.updatedAt}">${day}</time>. <a href="${esc(`${site.base}/a/${a.slug}.md`)}">This page as Markdown</a></small></p>
</article>`,
        data: [
          { '@context': 'https://schema.org', '@type': 'Article', headline: a.title, description: a.description, articleSection: a.category, url, mainEntityOfPage: url, datePublished: a.publishedAt, dateModified: a.updatedAt, author: { '@type': 'Organization', name: site.name, url: site.url }, publisher: { '@type': 'Organization', name: site.name, url: site.url } },
          { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: site.name, item: site.url },
            { '@type': 'ListItem', position: 2, name: a.category, item: `${site.url}/c/${a.categorySlug}` },
            { '@type': 'ListItem', position: 3, name: a.title, item: url },
          ] },
        ],
      });
    },
    // Links between articles become absolute, so the text also works outside this site.
    markdown: (a) => `# ${plain(a.title)}\n\n> ${plain(a.description)}\n\nSource: ${address(a.slug)}\nUpdated: ${a.updatedAt.slice(0, 10)}\n\n${a.body.replace(/\]\((\/[ac]\/[a-z0-9-]+)/g, (_, path) => `](${site.url}${path}`)}\n`,
    sitemap(cards) {
      const entry = (loc, at) => `<url><loc>${esc(loc)}</loc>${at ? `<lastmod>${new Date(at).toISOString()}</lastmod>` : ''}</url>`;
      return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[
        entry(site.url), ...groups(cards).map((g) => entry(`${site.url}/c/${g[0].categorySlug}`)), ...cards.map((c) => entry(address(c.slug), c.updatedAt)),
      ].join('\n')}\n</urlset>\n`;
    },
    llms: (cards) => `# ${plain(site.name)}\n\n> ${plain(site.text)}\n${groups(cards).map((g) => `\n## ${plain(g[0].category)}\n\n${g.map((c) => `- [${plain(c.title)}](${address(c.slug)}.md): ${plain(c.description)}`).join('\n')}\n`).join('')}`,
    preview: render,
  };
}
module.exports = { createPages, CSP };
