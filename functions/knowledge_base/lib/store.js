'use strict';
// The only file that talks to Catalyst. All ZCQL is built here.
const { zcAuth } = require('@zcatalyst/auth');
const { Datastore } = require('@zcatalyst/datastore');

const ARTICLES = 'KbArticles';
const VERSIONS = 'KbVersions';
const RELEASES = 'KbReleases';
const ADDRESSES = 'KbAddresses';
// By default, one SELECT returns up to 300 rows.
const ROWS = 300;

const hex = (v) => { if (!/^[0-9a-f]{32}$/.test(v)) throw new Error('Unsafe key for ZCQL'); return `'${v}'`; };
const slugText = (v) => { if (!/^[a-z0-9-]{1,80}$/.test(v)) throw new Error('Unsafe address for ZCQL'); return `'${v}'`; };
const word = (v) => { if (!/^[\p{L}\p{M}\p{N}]{1,100}$/u.test(v)) throw new Error('Unsafe word for ZCQL'); return `'*${v}*'`; };
const int = (v) => { if (!Number.isSafeInteger(v) || v < 0) throw new Error('Unsafe number for ZCQL'); return String(v); };
const digits = (v) => { if (!/^\d{1,20}$/.test(v)) throw new Error('Unsafe ROWID for ZCQL'); return v; };

const CARD = 'ROWID, article_key, draft_no, draft_title, live_state, release_no, live_no, live_slug, live_title, live_description, category_name, category_slug, updated_at_ms';
const toCard = (r) => ({ rowId: String(r.ROWID), id: r.article_key, draftNo: Number(r.draft_no), draftTitle: r.draft_title, live: r.live_state === 'live', release: Number(r.release_no), version: Number(r.live_no), slug: r.live_slug, title: r.live_title, description: r.live_description, category: r.category_name, categorySlug: r.category_slug, updatedAt: Number(r.updated_at_ms) });
const toVersion = (r) => ({ articleId: r.article_key, version: Number(r.version_no), title: r.title, slug: r.slug, category: r.category, description: r.description, body: r.body_text, by: r.saved_by, at: Number(r.saved_at_ms), token: r.save_token });
const toRelease = (r) => ({ articleId: r.article_key, release: Number(r.release_no), version: Number(r.version_no), by: r.released_by, at: Number(r.released_at_ms), token: r.release_token });

// Admin scope: readers and staff have no Catalyst sign-in here. index.js checks the staff key first.
async function connect(req) {
  const app = await zcAuth.init(req, { scope: 'admin' });
  const datastore = new Datastore(app);
  const query = async (table, zcql) => (await datastore.executeZCQLQuery(zcql) || []).map((row) => row[table]);
  // false: the unique value is taken. The caller finds out by whom.
  const insert = async (table, row) => {
    try { await datastore.table(table).insertRow(row); return true; } catch (err) {
      if (err?.code === 'DUPLICATE_VALUE') return false;
      throw err;
    }
  };
  const latest = (table, id, column) => query(table, `SELECT * FROM ${table} WHERE article_key = ${hex(id)} ORDER BY ${column} DESC LIMIT 1`);

  return {
    // version_key and release_key are unique: each number exists once per article.
    insertVersion: (v) => insert(VERSIONS, {
      version_key: `${v.articleId}:${v.version}`, article_key: v.articleId, version_no: v.version, title: v.title, slug: v.slug,
      category: v.category, description: v.description, body_text: v.body, saved_by: v.by, saved_at_ms: v.at, save_token: v.token,
    }),
    getVersion: async (id, version) => (await query(VERSIONS, `SELECT * FROM ${VERSIONS} WHERE article_key = ${hex(id)} AND version_no = ${int(version)} LIMIT 1`)).map(toVersion)[0],
    latestVersion: async (id) => (await latest(VERSIONS, id, 'version_no')).map(toVersion)[0],
    listVersions: async (id) => (await query(VERSIONS, `SELECT version_no, title, saved_by, saved_at_ms FROM ${VERSIONS} WHERE article_key = ${hex(id)} ORDER BY version_no DESC LIMIT ${ROWS}`)).map(toVersion),

    insertRelease: (r) => insert(RELEASES, { release_key: `${r.articleId}:${r.release}`, article_key: r.articleId, release_no: r.release, version_no: r.version, released_by: r.by, released_at_ms: r.at, release_token: r.token }),
    getRelease: async (id, release) => (await query(RELEASES, `SELECT * FROM ${RELEASES} WHERE article_key = ${hex(id)} AND release_no = ${int(release)} LIMIT 1`)).map(toRelease)[0],
    latestRelease: async (id) => (await latest(RELEASES, id, 'release_no')).map(toRelease)[0],

    // slug is unique: an address belongs to one article for good.
    insertAddress: (slug, articleId, at) => insert(ADDRESSES, { slug, article_key: articleId, claimed_at_ms: at }),
    addressOwner: async (slug) => (await query(ADDRESSES, `SELECT * FROM ${ADDRESSES} WHERE slug = ${slugText(slug)} LIMIT 1`))[0]?.article_key,

    insertArticle: (id, card) => insert(ARTICLES, { article_key: id, ...cardRow(card) }),
    getCard: async (id) => (await query(ARTICLES, `SELECT ${CARD} FROM ${ARTICLES} WHERE article_key = ${hex(id)} LIMIT 1`)).map(toCard)[0],
    // Text goes in as JSON, not as ZCQL.
    updateCard: (rowId, card) => datastore.table(ARTICLES).updateRow({ ROWID: rowId, ...cardRow(card) }),
    async listCards({ liveOnly, categorySlug }) {
      const all = [];
      for (let after = '0'; ;) {
        const more = `${liveOnly ? " AND live_state = 'live'" : ''}${categorySlug ? ` AND category_slug = ${slugText(categorySlug)}` : ''}`;
        const rows = await query(ARTICLES, `SELECT ${CARD} FROM ${ARTICLES} WHERE ROWID > ${digits(after)}${more} ORDER BY ROWID ASC LIMIT ${ROWS}`);
        all.push(...rows.map(toCard));
        if (rows.length < ROWS) return all;
        after = String(rows.at(-1).ROWID);
      }
    },
    search: async (words, limit) => (await query(ARTICLES, `SELECT ${CARD} FROM ${ARTICLES} WHERE live_state = 'live'${words.map((w) => ` AND search_text LIKE ${word(w)}`).join('')} ORDER BY updated_at_ms DESC LIMIT ${int(limit)}`)).map(toCard),
  };
}
// Every column always gets a value, so nothing of an older card stays behind.
const cardRow = (c) => ({
  draft_no: c.draftNo, draft_title: c.draftTitle, live_state: c.live ? 'live' : 'hidden', release_no: c.release, live_no: c.version, live_slug: c.slug, live_title: c.title,
  live_description: c.description, category_name: c.category, category_slug: c.categorySlug, search_text: c.searchText, updated_at_ms: c.updatedAt,
});
module.exports = { connect };
