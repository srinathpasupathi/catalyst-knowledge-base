'use strict';
// The rules. No SDK calls.
const { randomBytes } = require('node:crypto');
const { ApiError } = require('./errors');
const { searchForm, slugOf } = require('./input');
const newId = () => randomBytes(16).toString('hex');
const iso = (ms) => new Date(ms).toISOString();
const SEARCH_LIMIT = 30;
const PAUSES = [150, 500, 1200]; // Milliseconds before the lists are tried again

function createArticles({ store, now = Date.now, log = console.error }) {
  async function newest(id) {
    const found = await store.latestVersion(id);
    if (!found) throw new ApiError(404, 'no_article', 'No such article');
    return found;
  }
  function cardOf(draft, release, live) {
    return {
      draftNo: draft.version, draftTitle: draft.title, live: Boolean(live), release: release?.release || 0, version: live?.version || 0,
      slug: live?.slug || '-', title: live?.title || '-', description: live?.description || '-', category: live?.category || '-',
      categorySlug: live ? slugOf(live.category) : '-', updatedAt: release?.at || draft.at,
      searchText: live ? searchForm(`${live.title} ${live.description} ${live.body}`).slice(0, 10000).toWellFormed() : '-', // Lower case can be longer. A cut can split an emoji
    };
  }
  // KbArticles is a copy for lists and search. After writing it, look again: if a newer version or
  // release came in meanwhile, write again. So whoever writes last also sees the newest state.
  async function refresh(id) {
    for (let i = 0; i < 5; i += 1) {
      const [draft, release, card] = await Promise.all([store.latestVersion(id), store.latestRelease(id), store.getCard(id)]);
      if (card && card.draftNo === draft.version && card.release === (release?.release || 0)) return;
      const next = cardOf(draft, release, release?.version ? await store.getVersion(id, release.version) : null);
      if (card) await store.updateCard(card.rowId, next); else await store.insertArticle(id, next);
    }
  }
  // The version or release is saved already, so a failure here must not look like a failed save.
  // It is tried again, because a hidden article would stay in the lists otherwise.
  async function refreshLater(id) {
    for (let i = 0; ; i += 1) {
      try { return await refresh(id); } catch (err) {
        if (i === PAUSES.length) return log('refresh failed', err?.statusCode, err?.code);
        await new Promise((done) => { setTimeout(done, PAUSES[i]); });
      }
    }
  }

  async function saveVersion(id, base, content, staff) {
    const mine = { ...content, articleId: id, version: base + 1, by: staff, at: now(), token: newId() };
    const inserted = await store.insertVersion(mine);
    // A duplicate can be our own row, sent twice by the SDK. The random token tells.
    if (!inserted && (await store.getVersion(id, base + 1))?.token !== mine.token) throw changed();
    await refreshLater(id);
    return { id, version: mine.version };
  }
  const changed = () => new ApiError(409, 'changed_meanwhile', 'Somebody else saved a newer version. Your text is not saved yet');
  const content = ({ title, slug, category, description, body }) => ({ title, slug, category, description, body });

  async function release(id, { version, release: seen }, staff) {
    const conflict = () => new ApiError(409, 'released_meanwhile', 'Somebody else published or hid this article. Look again first');
    await newest(id);
    const last = await store.latestRelease(id);
    if ((last?.release || 0) !== seen) throw conflict();
    if (!version && !last?.version) throw new ApiError(409, 'not_public', 'This article is not public');
    if (version) {
      const wanted = await store.getVersion(id, version);
      if (!wanted) throw new ApiError(404, 'no_version', 'No such version');
      if (!await store.insertAddress(wanted.slug, id, now()) && await store.addressOwner(wanted.slug) !== id) {
        throw new ApiError(409, 'address_taken', 'Another article uses this address, or used it before');
      }
    }
    const mine = { articleId: id, release: seen + 1, version, by: staff, at: now(), token: newId() };
    // This one insert publishes. Before it readers get the old version, after it the new one.
    if (!await store.insertRelease(mine) && (await store.getRelease(id, seen + 1))?.token !== mine.token) throw conflict();
    await refreshLater(id);
    return { id, release: mine.release, live_version: version || null };
  }

  return {
    // For readers. Returns { article }, { moved } or null.
    async read(slug) {
      const id = await store.addressOwner(slug);
      const last = id && await store.latestRelease(id);
      if (!last?.version) return null;
      const live = await store.getVersion(id, last.version);
      if (!live) throw new Error('Published version not readable');
      if (live.slug !== slug) return { moved: live.slug };
      const first = last.release === 1 ? last : await store.getRelease(id, 1);
      return { article: { ...content(live), categorySlug: slugOf(live.category), publishedAt: iso(first?.at || last.at), updatedAt: iso(last.at) } };
    },
    async listLive(categorySlug) {
      return (await store.listCards({ liveOnly: true, categorySlug })).sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
    },
    search: async (words) => (words.length ? store.search(words, SEARCH_LIMIT) : []),

    // For staff.
    async list() {
      const cards = await store.listCards({ liveOnly: false });
      return { articles: cards.map((c) => ({ id: c.id, title: c.draftTitle, version: c.draftNo, live_version: c.live ? c.version : null, address: c.live ? c.slug : null })).sort((a, b) => a.title.localeCompare(b.title)) };
    },
    create: (input, staff) => saveVersion(newId(), 0, input, staff),
    async get(id) {
      const draft = await newest(id);
      // Repairs the lists if an earlier refresh failed.
      await refreshLater(id);
      const [last, versions] = await Promise.all([store.latestRelease(id), store.listVersions(id)]);
      return {
        id, version: draft.version, ...content(draft), release: last?.release || 0, live_version: last?.version || null,
        versions: versions.map((v) => ({ version: v.version, title: v.title, by: v.by, at: iso(v.at) })),
      };
    },
    async version(id, version) {
      const found = await store.getVersion(id, version);
      if (!found) throw new ApiError(404, 'no_version', 'No such version');
      return { id, version, ...content(found), by: found.by, at: iso(found.at) };
    },
    // base is the version the editor started from. Each save is a new row; nothing is overwritten.
    async save(id, base, input, staff) {
      if ((await newest(id)).version !== base) throw changed();
      return saveVersion(id, base, input, staff);
    },
    async restore(id, { from, base }, staff) {
      if ((await newest(id)).version !== base) throw changed();
      const old = await store.getVersion(id, from);
      if (!old) throw new ApiError(404, 'no_version', 'No such version');
      return saveVersion(id, base, content(old), staff);
    },
    release,
  };
}
module.exports = { createArticles };
