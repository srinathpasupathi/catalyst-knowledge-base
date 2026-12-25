'use strict';
const { createHash, timingSafeEqual } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ApiError } = require('./lib/errors');
const read = require('./lib/input');
const { connect } = require('./lib/store');
const { createArticles } = require('./lib/articles');
const { createPages, CSP } = require('./lib/pages');

const HTML = 'text/html; charset=utf-8';
const STAFF_PAGE = fs.readFileSync(path.join(__dirname, 'public', 'staff.html'), 'utf8');
// Only the script and the style in our own file may run.
const allow = (tag) => `'sha256-${createHash('sha256').update(STAFF_PAGE.split(`<${tag}>`)[1].split(`</${tag}>`)[0]).digest('base64')}'`;
const STAFF_CSP = `default-src 'none'; script-src ${allow('script')}; style-src ${allow('style')}; img-src https:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`;

module.exports = async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    if (err instanceof ApiError) return json(res, err.status, { error: { code: err.code, message: err.message } });
    if (err?.statusCode === 429) return json(res, 429, { error: { code: 'busy', message: 'Too many requests. Try again shortly' } });
    // Chosen fields only. SDK errors can carry request headers or a raw reply.
    console.error('knowledge_base failed', { status: err?.statusCode, code: err?.code, name: err?.name });
    return json(res, 500, { error: { code: 'internal', message: 'Something went wrong' } });
  }
};

// The address of the site comes from the settings, never from the request.
function siteSettings() {
  let url;
  try { url = new URL(process.env.KB_SITE_URL); } catch { /* reported below */ }
  const local = url && ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (!url || !(url.protocol === 'https:' || local) || url.search || url.hash || url.username) throw new ApiError(500, 'not_configured', 'KB_SITE_URL must be the https address of this function');
  const base = url.pathname.replace(/\/+$/, '');
  return { url: url.origin + base, base, name: process.env.KB_SITE_NAME || 'Help centre', text: process.env.KB_SITE_TEXT || 'Answers to common questions' };
}

async function route(req, res) {
  const url = new URL(`http://local${req.url}`);
  const where = url.pathname.replace(/\/+$/, '') || '/';
  const at = (method, pattern) => (req.method === method ? pattern.exec(where) : null);
  const articles = async () => createArticles({ store: await connect(req) });
  const pages = createPages(siteSettings());
  const show = (type, content, more) => cached(req, res, type, content, more);
  let m;

  if (where === '/staff' && req.method === 'GET') return send(res, 200, HTML, STAFF_PAGE, { 'Content-Security-Policy': STAFF_CSP, 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
  if (where.startsWith('/staff/')) return staffRoute();

  if (at('GET', /^\/$/)) return show(HTML, pages.home(await (await articles()).listLive()));
  if ((m = at('GET', /^\/a\/([a-z0-9-]{1,80})(\.md)?$/))) {
    const found = await (await articles()).read(m[1]);
    if (!found) return missing();
    // no-cache: an address can move back later, and a browser must not remember the old way for good.
    if (found.moved) return send(res, 301, 'text/plain; charset=utf-8', 'Moved', { Location: `${siteSettings().base}/a/${found.moved}${m[2] || ''}`, 'Cache-Control': 'no-cache' });
    if (m[2]) return show('text/markdown; charset=utf-8', pages.markdown(found.article), { 'X-Robots-Tag': 'noindex' });
    return show(HTML, pages.article(found.article));
  }
  if ((m = at('GET', /^\/c\/([a-z0-9-]{1,80})$/))) {
    const cards = await (await articles()).listLive(m[1]);
    return cards.length ? show(HTML, pages.category(cards)) : missing();
  }
  if (at('GET', /^\/search$/)) {
    const { q, words } = read.readSearch(url.searchParams);
    return show(HTML, pages.search(q, await (await articles()).search(words)));
  }
  if (at('GET', /^\/sitemap\.xml$/)) return show('application/xml; charset=utf-8', pages.sitemap(await (await articles()).listLive()));
  if (at('GET', /^\/llms\.txt$/)) return show('text/plain; charset=utf-8', pages.llms(await (await articles()).listLive()));
  return missing();

  function missing() { return send(res, 404, HTML, pages.notFound(), { 'Content-Security-Policy': CSP }); }

  async function staffRoute() {
    const staff = staffName(req);
    const input = async (check) => check(await body(req, 80 * 1024));
    if (at('GET', /^\/staff\/articles$/)) return json(res, 200, await (await articles()).list());
    if (at('POST', /^\/staff\/articles$/)) {
      const article = await input(read.readArticle);
      return json(res, 201, await (await articles()).create(article, staff));
    }
    if (at('POST', /^\/staff\/preview$/)) return json(res, 200, { html: pages.preview(await input(read.readMarkdown)) });
    if ((m = at('GET', /^\/staff\/articles\/([0-9a-f]{32})$/))) return json(res, 200, await (await articles()).get(m[1]));
    if ((m = at('GET', /^\/staff\/articles\/([0-9a-f]{32})\/versions\/([1-9]\d{0,4})$/))) return json(res, 200, await (await articles()).version(m[1], Number(m[2])));
    if ((m = at('POST', /^\/staff\/articles\/([0-9a-f]{32})\/versions$/))) {
      const { base, article } = await input((b) => ({ article: read.readArticle(b), base: read.readBase(b) }));
      return json(res, 201, await (await articles()).save(m[1], base, article, staff));
    }
    if ((m = at('POST', /^\/staff\/articles\/([0-9a-f]{32})\/restore$/))) {
      const wanted = await input(read.readRestore);
      return json(res, 201, await (await articles()).restore(m[1], wanted, staff));
    }
    if ((m = at('POST', /^\/staff\/articles\/([0-9a-f]{32})\/(publish|hide)$/))) {
      const wanted = await input(m[2] === 'hide' ? read.readUnpublish : read.readPublish);
      return json(res, 200, await (await articles()).release(m[1], wanted, staff));
    }
    throw new ApiError(404, 'no_route', 'No such address');
  }
}

// KB_STAFF_KEYS is "name:sha256,name:sha256". If it is missing, the staff routes stay closed.
function staffName(req) {
  const key = String(req.headers['x-staff-key'] || '');
  const given = createHash('sha256').update(key).digest();
  let found;
  for (const entry of (process.env.KB_STAFF_KEYS || '').split(',')) {
    const [, name, hash] = /^([a-z]{1,30}):([0-9a-f]{64})$/.exec(entry.trim()) || [];
    if (hash && timingSafeEqual(given, Buffer.from(hash, 'hex'))) found = name;
  }
  // The length check keeps the hash of an empty or very short key from opening the staff routes.
  if (!found || key.length < 24) throw new ApiError(401, 'unauthorized', 'Send a valid x-staff-key header');
  return found;
}

async function body(req, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= max) chunks.push(chunk); else chunks.length = 0;
  }
  if (size > max) throw new ApiError(413, 'too_large', 'The request is too large');
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new ApiError(400, 'bad_json', 'The body is not valid JSON'); }
}
// Browsers and crawlers ask again each time, and get 304 if nothing changed.
function cached(req, res, type, content, more = {}) {
  const etag = `"${createHash('sha256').update(content).digest('hex').slice(0, 32)}"`;
  const headers = { 'Cache-Control': 'no-cache', ETag: etag, 'Content-Security-Policy': CSP, ...more };
  if (String(req.headers['if-none-match'] || '').replace(/W\//g, '').split(/\s*,\s*/).includes(etag)) { res.writeHead(304, headers); return res.end(); }
  return send(res, 200, type, content, headers);
}
function send(res, status, type, content, more = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(content), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...more });
  res.end(content);
}
const json = (res, status, value) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));
