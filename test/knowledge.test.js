'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { start, schema, ANNA, BEN, SITE } = require('./helpers');
let app;
before(async () => { app = await start(); });
after(() => app.stop());
beforeEach(() => app.reset());

const text = (extra = {}) => ({ title: 'Brew tea', category: 'Tea', description: 'How to brew tea.', body: 'Use **hot** water.', ...extra });
const staff = (where, body, key = ANNA) => app.call(body ? 'POST' : 'GET', where, { key, body });
const get = (where, headers) => app.call('GET', where, { headers });
const create = async (extra) => (await staff('/staff/articles', text(extra))).json.id;
const save = (id, base, extra, key) => staff(`/staff/articles/${id}/versions`, { ...text(extra), base }, key);
const publish = (id, version, release, key) => staff(`/staff/articles/${id}/publish`, { version, release }, key);
const online = async (extra) => { const id = await create(extra); assert.equal((await publish(id, 1, 0)).status, 200); return id; };
const rows = (table) => app.fake.rows[table];
const quiet = async (work) => { const log = console.error; console.error = () => {}; try { return await work(); } finally { console.error = log; } };
const broken = { status: 500, body: { status: 'failure', data: { error_code: 'INTERNAL_SERVER_ERROR', message: 'x' } } };
const jsonLd = (html) => JSON.parse(html.split('<script type="application/ld+json">')[1].split('</script>')[0]);

test('every staff route needs a key, and an empty or short key never works', async () => {
  const id = 'a'.repeat(32);
  for (const key of [undefined, 'wrong', 'short', `${ANNA}x`]) {
    for (const [method, where] of [['GET', '/staff/articles'], ['POST', '/staff/articles'], ['POST', '/staff/preview'], ['GET', `/staff/articles/${id}`], ['GET', `/staff/articles/${id}/versions/1`],
      ['POST', `/staff/articles/${id}/versions`], ['POST', `/staff/articles/${id}/restore`], ['POST', `/staff/articles/${id}/publish`], ['POST', `/staff/articles/${id}/hide`]]) {
      assert.equal((await app.call(method, where, { key })).status, 401, `${where} with ${key}`);
    }
  }
  assert.equal(app.net.calls.length, 0);
});

test('a draft is nowhere for readers, a published article is everywhere', async () => {
  const id = await create();
  const places = ['/', '/c/tea', '/search?q=tea', '/sitemap.xml', '/llms.txt'];
  for (const where of places) assert.ok(!/\/a\//.test((await get(where)).text), where);
  for (const where of ['/a/brew-tea', '/a/brew-tea.md', '/c/tea']) assert.equal((await get(where)).status, 404, where);
  await publish(id, 1, 0);
  for (const where of places) assert.ok((await get(where)).text.includes('/a/brew-tea'), where);
  await staff(`/staff/articles/${id}/hide`, { release: 1 });
  for (const where of places) assert.ok(!(await get(where)).text.includes('/a/brew-tea'), where);
  assert.equal((await get('/a/brew-tea')).status, 404);
  assert.equal((await staff(`/staff/articles/${id}/hide`, { release: 2 })).json.error.code, 'not_public');
});

test('an article page has what search engines need', async () => {
  await online({ title: 'Tea & "milk" </script><b>', slug: 'tea-milk', description: 'It\'s <easy>' });
  const page = await get('/a/tea-milk');
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(page.text, /<title>Tea &amp; &quot;milk&quot; &lt;\/script&gt;&lt;b&gt; \| Tea &amp; Co help<\/title>/);
  assert.match(page.text, /<meta name="description" content="It&#39;s &lt;easy&gt;">/);
  assert.ok(page.text.includes(`<link rel="canonical" href="${SITE}/a/tea-milk">`));
  assert.equal(page.text.match(/<h1>/g).length, 1);
  assert.ok(page.text.includes('Use <strong>hot</strong> water.'));
  assert.ok(!page.text.includes('noindex'));
  assert.equal(page.text.match(/<script/g).length, 1);
  const [article, crumbs] = jsonLd(page.text);
  assert.equal(article.headline, 'Tea & "milk" </script><b>');
  assert.equal(article.url, `${SITE}/a/tea-milk`);
  assert.match(article.dateModified, /^\d{4}-\d\d-\d\dT/);
  assert.equal(crumbs.itemListElement.length, 3);
});

test('sitemap, llms.txt and Markdown', async () => {
  await online({ title: 'Tea [new](x)', slug: 'tea-new', body: 'See [cups](/a/cups).' });
  const map = await get('/sitemap.xml');
  assert.match(map.headers.get('content-type'), /^application\/xml/);
  assert.deepEqual([...map.text.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]), [SITE, `${SITE}/c/tea`, `${SITE}/a/tea-new`]);
  assert.match(map.text, /<lastmod>\d{4}-/);
  const llms = await get('/llms.txt');
  assert.equal(llms.text, `# Tea & Co help\n\n> Answers about tea\n\n## Tea\n\n- [Tea \\[new\\]\\(x\\)](${SITE}/a/tea-new.md): How to brew tea.\n`);
  const md = await get('/a/tea-new.md');
  assert.match(md.headers.get('content-type'), /^text\/markdown/);
  assert.ok(md.text.includes(`[cups](${SITE}/a/cups)`));
});

test('a hostile title, category or description is plain text in llms.txt and in the Markdown', async () => {
  const evil = '[x](javascript:alert(1)) <script>';
  await online({ title: evil, slug: 'evil', category: evil, description: evil });
  for (const where of ['/llms.txt', '/a/evil.md']) {
    const { text: out } = await get(where);
    assert.ok(out.includes('\\[x\\]\\(javascript'), where);
    assert.doesNotMatch(out, /(?<!\\)\]\(javascript|(?<!\\)<script/, where);
  }
});

test('Markdown cannot bring in script, HTML or unsafe links', async () => {
  const attacks = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '[a](javascript:alert(1))', '[a](JaVaScRiPt:alert(1))', '[a](&#106;avascript:alert(1))', '[a](java\nscript:alert(1))', '[a](data:text/html,x)',
    '[a](vbscript:x)', '[a](file:///etc/passwd)', '[a](//evil.example)', '[a](/\\evil.example)', '[a](/staff)', '<javascript:alert(1)>', '![a](javascript:x)', '![a](http://plain.example/x.png)', '![a](data:image/svg+xml;base64,AAAA)',
    '[a]: javascript:alert(1)\n\n[a]', '[a](https://ok.example "\\" onclick=alert(1) x=\\"")', '![" onerror="alert(1)](https://ok.example/x.png)', '```"><script>\nx\n```'];
  for (const body of attacks) {
    const { html } = (await staff('/staff/preview', { body })).json;
    const tags = html.match(/<[a-z][^>]*>/gi) || [];
    for (const tag of tags) {
      assert.doesNotMatch(tag, /^<(script|iframe|object|style|svg|form)/i, body);
      const attributes = tag.replace(/"[^"]*"/g, '""');
      assert.doesNotMatch(attributes, /\son\w+=/i, `${body} gave ${tag}`);
      const target = /(?:href|src)="([^"]*)"/.exec(tag)?.[1];
      if (target !== undefined) assert.match(target, /^https:\/\/ok\.example/, `${body} gave ${tag}`);
    }
  }
  const good = (await staff('/staff/preview', { body: '# Top\n\n[a](https://ok.example/x) [b](mailto:a@example.com) [c](/a/cups) [d](#x) ![e](https://ok.example/x.png)' })).json.html;
  for (const part of ['<h2>Top</h2>', 'href="https://ok.example/x"', 'href="mailto:a@example.com"', 'href="/server/knowledge_base/a/cups"', 'href="#x"', 'src="https://ok.example/x.png"']) assert.ok(good.includes(part), part);
});

test('no public page allows a script', async () => {
  await online();
  for (const where of ['/', '/a/brew-tea', '/c/tea', '/search?q=x', '/nothing']) {
    const policy = (await get(where)).headers.get('content-security-policy');
    assert.match(policy, /default-src 'none'/);
    assert.doesNotMatch(policy, /script-src|unsafe/);
  }
  assert.doesNotMatch((await get('/staff')).text, /innerHTML|insertAdjacentHTML|document\.write| on\w+="/);
});

test('two editors save at once: one version is saved, the other is told', async () => {
  const id = await create();
  for (let base = 1; base < 6; base += 1) {
    const both = await Promise.all([save(id, base, { body: 'from anna' }), save(id, base, { body: 'from ben' }, BEN)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
    const winner = both[0].status === 201 ? 'anna' : 'ben';
    const now = (await staff(`/staff/articles/${id}`)).json;
    assert.deepEqual([now.version, now.body, now.versions[0].by], [base + 1, `from ${winner}`, winner]);
  }
  assert.equal((await save(id, 2)).status, 409);
  assert.equal((await save(id, 50)).status, 409);
  assert.equal(rows('KbVersions').length, 6);
});

test('somebody saves between the check and the insert: the later save is refused', async () => {
  const id = await create();
  let once = false;
  app.fake.hook = (c) => {
    if (c.path.endsWith('/table/KbVersions/row') && !once) {
      once = true;
      rows('KbVersions').push({ ...rows('KbVersions')[0], ROWID: '999999', version_key: `${id}:2`, version_no: '2', body_text: 'from ben', saved_by: 'ben', save_token: 'f'.repeat(32) });
    }
    return undefined;
  };
  assert.equal((await save(id, 1, { body: 'from anna' })).json.error.code, 'changed_meanwhile');
  assert.equal((await staff(`/staff/articles/${id}`)).json.body, 'from ben');
  assert.equal(rows('KbVersions').length, 2);
});

test('a save whose answer was lost still counts as mine', async () => {
  const id = await create();
  for (const table of ['KbVersions', 'KbReleases', 'KbAddresses']) {
    let dropped = 0;
    app.fake.hook = (c) => (c.path.endsWith(`/table/${table}/row`) && dropped++ === 0 ? { dropAfter: true } : undefined);
    const base = rows('KbVersions').length;
    if (table === 'KbVersions') assert.equal((await save(id, base)).status, 201);
    else assert.equal((await publish(id, base, rows('KbReleases').length)).status, 200, table);
    assert.ok(dropped > 1, table);
  }
  assert.deepEqual([rows('KbVersions').length, rows('KbReleases').length], [2, 2]);
});

test('publishing is one step: the page changes only with the release row', async () => {
  const id = await online({ title: 'Old title', slug: 'x', body: 'Old text' });
  await save(id, 1, { title: 'New title', slug: 'x', body: 'New text' });
  const seen = [];
  const look = async () => { const t = (await get('/a/x')).text; seen.push([t.includes('<h1>Old title'), t.includes('Old text'), t.includes('<h1>New title'), t.includes('New text')].map(Number).join('')); };
  await look();
  // Every write after the publish call fails, except the release row itself.
  app.fake.hook = (c) => (c.method === 'PATCH' ? broken : undefined);
  await quiet(async () => assert.equal((await publish(id, 2, 1)).status, 200));
  await look();
  assert.deepEqual(seen, ['1100', '0011']);
  // The list is behind, and opening the article in the editor repairs it.
  assert.ok((await get('/')).text.includes('Old title'));
  app.fake.hook = () => undefined;
  await staff(`/staff/articles/${id}`);
  assert.ok((await get('/')).text.includes('New title'));
});

test('readers during 10 publishes always see one whole version', async () => {
  const id = await online({ title: 'T1', slug: 'x', body: 'B1' });
  for (let v = 1; v < 11; v += 1) await save(id, v, { title: `T${v + 1}`, slug: 'x', body: `B${v + 1}` });
  let done = false;
  const reader = (async () => {
    let count = 0;
    while (!done) { const [, t, b] = /<h1>T(\d+)<\/h1>[\s\S]*<p>B(\d+)<\/p>/.exec((await get('/a/x')).text); assert.equal(t, b); count += 1; }
    return count;
  })();
  for (let r = 1; r < 11; r += 1) assert.equal((await publish(id, r + 1, r)).status, 200);
  done = true;
  assert.ok(await reader > 5);
});

test('two people publish at once: one wins, and the lists follow', async () => {
  const id = await online({ slug: 'x' });
  await save(id, 1, { title: 'Two', slug: 'x' }); await save(id, 2, { title: 'Three', slug: 'x' });
  assert.equal((await publish(id, 2, 7)).status, 409);
  for (let release = 1; release < 6; release += 1) {
    const both = await Promise.all([publish(id, 2, release), publish(id, 3, release, BEN)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    const title = both[0].status === 200 ? 'Two' : 'Three';
    assert.ok((await get('/a/x')).text.includes(`<h1>${title}</h1>`));
    assert.ok((await get('/c/tea')).text.includes(`>${title}</a>`));
  }
});

test('a slow update of the list cannot bring back an old state', async () => {
  const id = await online({ title: 'One', slug: 'x' });
  await save(id, 1, { title: 'Two', slug: 'x' }); await save(id, 2, { title: 'Three', slug: 'x' });
  // While the list is written for release 2, release 3 is saved, and its own update of the list never happens.
  let once = false;
  app.fake.hook = (c) => {
    if (c.method === 'PATCH' && !once) { once = true; rows('KbReleases').push({ ...rows('KbReleases').at(-1), ROWID: '999999', release_key: `${id}:3`, release_no: '3', version_no: '3' }); }
    return undefined;
  };
  await publish(id, 2, 1);
  assert.ok((await get('/')).text.includes('Three'));
});

test('a failed update of the lists is tried again, so a hidden article leaves them', async () => {
  const id = await online();
  let failed = 0;
  app.fake.hook = (c) => (c.method === 'PATCH' && failed++ < 2 ? broken : undefined);
  assert.equal((await staff(`/staff/articles/${id}/hide`, { release: 1 })).status, 200);
  assert.equal(failed, 3);
  assert.ok(!(await get('/sitemap.xml')).text.includes('/a/'));
});

test('restore brings an old version back as a new draft', async () => {
  const id = await online({ title: 'First', slug: 'x', body: 'one' });
  await save(id, 1, { title: 'Second', slug: 'x', body: 'two' });
  assert.equal((await staff(`/staff/articles/${id}/restore`, { from: 1, base: 1 })).status, 409);
  assert.equal((await staff(`/staff/articles/${id}/restore`, { from: 9, base: 2 })).status, 404);
  assert.equal((await staff(`/staff/articles/${id}/restore`, { from: 1, base: 2 })).json.version, 3);
  const now = (await staff(`/staff/articles/${id}`)).json;
  assert.deepEqual([now.title, now.body, now.live_version, now.versions.length], ['First', 'one', 1, 3]);
  assert.equal((await staff(`/staff/articles/${id}/versions/2`)).json.body, 'two');
});

test('a changed address redirects, also twice and back again', async () => {
  const id = await online({ slug: 'one' });
  await save(id, 1, { slug: 'two' });
  assert.equal((await get('/a/one')).status, 200);
  await publish(id, 2, 1);
  const moved = await get('/a/one');
  assert.deepEqual([moved.status, moved.headers.get('location'), moved.headers.get('cache-control')], [301, '/server/knowledge_base/a/two', 'no-cache']);
  assert.equal((await get('/a/one.md')).headers.get('location'), '/server/knowledge_base/a/two.md');
  await save(id, 2, { slug: 'three' }); await publish(id, 3, 2);
  for (const old of ['one', 'two']) assert.equal((await get(`/a/${old}`)).headers.get('location'), '/server/knowledge_base/a/three');
  await publish(id, 1, 3);
  assert.equal((await get('/a/one')).status, 200);
  assert.equal((await get('/a/three')).headers.get('location'), '/server/knowledge_base/a/one');
});

test('an address belongs to one article, also when both publish at once', async () => {
  const [a, b] = [await create({ slug: 'same' }), await create({ slug: 'same' })];
  const both = await Promise.all([publish(a, 1, 0), publish(b, 1, 0)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const [winner, loser] = both[0].status === 200 ? [a, b] : [b, a];
  await save(winner, 1, { slug: 'other' }); await publish(winner, 2, 1);
  assert.equal((await publish(loser, 1, 0)).json.error.code, 'address_taken');
  assert.equal((await get('/a/same')).status, 301);
});

test('search finds all words in any case and never fails on odd input', async () => {
  await online({ title: 'Grüner Tee', slug: 'gruener-tee', body: 'Water at 75 degrees' });
  await online({ title: 'Black tea', slug: 'black-tea', body: 'Boiling water' });
  const hits = async (q) => [...(await get(`/search?q=${encodeURIComponent(q)}`)).text.matchAll(/\/a\/([a-z-]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(await hits('WATER'), ['black-tea', 'gruener-tee']);
  assert.deepEqual(await hits('water grüner'), ['gruener-tee']);
  assert.deepEqual(await hits('water gru\u0308ner'), ['gruener-tee']);
  assert.deepEqual(await hits('nothing'), []);
  for (const odd of ['', "' OR 1=1", '*', '%', '\ud800', 'a'.repeat(500), '"><script>']) {
    const r = await get(`/search?q=${encodeURIComponent(odd.toWellFormed())}`);
    assert.equal(r.status, 200, odd.slice(0, 20));
    assert.ok(!r.text.includes('"><script>'));
    assert.match(r.text, /noindex/);
  }
});

test('search finds the last word of the longest article', async () => {
  await online({ title: 't'.repeat(120), slug: 'long', description: 'd'.repeat(200), body: `${'x '.repeat(4796)}lastword` });
  assert.ok((await get('/search?q=lastword')).text.includes('/a/long'));
});

test('bad input gets 400 and saves nothing', async () => {
  for (const extra of [{ title: '' }, { title: 'x'.repeat(121) }, { title: '東京' }, { slug: 'Not OK' }, { slug: '../x' }, { slug: 5 }, { category: '???' }, { description: 'x'.repeat(201) }, { body: 'x'.repeat(9601) }, { body: 7 }]) {
    assert.equal((await staff('/staff/articles', text(extra))).status, 400, JSON.stringify(extra).slice(0, 40));
  }
  assert.equal((await app.call('POST', '/staff/articles', { key: ANNA, raw: 'null' })).status, 400);
  assert.equal((await app.call('POST', '/staff/articles', { key: ANNA, raw: 'x'.repeat(90000) })).status, 413);
  assert.equal(rows('KbVersions').length, 0);
  assert.equal((await staff('/staff/articles', text({ title: '東京', slug: 'tokyo', body: '茶'.repeat(9600) }))).status, 201);
  // The copy for the search is cut at 10,000 characters. That must not leave half an emoji.
  await online({ title: 'Emoji', slug: 'emoji', description: 'ab', body: '\u0130'.repeat(400) + '\u{1F375}'.repeat(4600) });
  assert.ok(rows('KbArticles').every((r) => r.search_text.isWellFormed()));
  const id = await create();
  for (const wrong of [{}, { version: 1 }, { version: '1', release: 0 }, { version: 0, release: 0 }]) assert.equal((await staff(`/staff/articles/${id}/publish`, wrong)).status, 400);
  assert.equal((await publish(id, 9, 0)).status, 404);
  assert.equal((await publish('b'.repeat(32), 1, 0)).status, 404);
});

test('ETag gives 304 until the page changes', async () => {
  const id = await online({ slug: 'x' });
  const etag = (await get('/a/x')).headers.get('etag');
  assert.equal((await get('/a/x', { 'if-none-match': `W/${etag}` })).status, 304);
  await save(id, 1, { slug: 'x', body: 'new' }); await publish(id, 2, 1);
  assert.equal((await get('/a/x', { 'if-none-match': etag })).status, 200);
});

test('lists go on after 300 articles', async () => {
  await online();
  const [row] = rows('KbArticles');
  for (let i = 0; i < 320; i += 1) rows('KbArticles').push({ ...row, ROWID: String(5000 + i), article_key: i.toString(16).padStart(32, '0'), live_slug: `n-${i}` });
  assert.equal((await get('/sitemap.xml')).text.match(/\/a\//g).length, 321);
});

test('a wrong site address closes the pages, and a busy Data Store gives 429', async () => {
  const before_ = process.env.KB_SITE_URL;
  for (const url of ['', 'help.example.com', 'http://help.example.com', 'https://help.example.com/?x']) {
    process.env.KB_SITE_URL = url;
    assert.equal((await get('/')).json.error.code, 'not_configured', url);
  }
  process.env.KB_SITE_URL = before_;
  app.fake.hook = () => ({ status: 429, body: { status: 'failure', data: { error_code: 'TOO_MANY_REQUESTS', message: 'x' } } });
  assert.equal((await get('/')).status, 429);
});

test('the tables in the README fit the code, and the app is always passed on', () => {
  assert.deepEqual(Object.entries(schema).map(([t, c]) => [t, Object.keys(c).filter((k) => c[k].unique)]), [['KbArticles', ['article_key']], ['KbVersions', ['version_key']], ['KbReleases', ['release_key']], ['KbAddresses', ['slug']]]);
  const store = fs.readFileSync(path.join(__dirname, '../functions/knowledge_base/lib/store.js'), 'utf8');
  assert.match(store, /zcAuth\.init\(req, \{ scope: 'admin' \}\)/);
  assert.match(store, /new Datastore\(app\)/);
});
