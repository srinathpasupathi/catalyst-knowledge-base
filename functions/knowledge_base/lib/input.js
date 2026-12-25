'use strict';
// Input checks. No Catalyst here.
const { ApiError } = require('./errors');
// Title, description and text together must fit into search_text (10,000 characters), or the
// search would miss the end of a long article.
const MAX_BODY = 9600;
const bad = (code, message) => new ApiError(400, code, message);

// Marks that turn the reading direction around can make a title or an address look like another one.
const DIRECTION = /[\u202a-\u202e\u2066-\u2069]/gu;
function text(body, field, max, lines) {
  if (typeof body?.[field] !== 'string') throw bad('bad_input', `${field} must be text`);
  let clean = body[field].toWellFormed().normalize('NFC').replace(DIRECTION, '');
  clean = lines
    ? clean.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, ' ').trimEnd()
    : clean.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  if (!clean.trim() || clean.length > max) throw bad('bad_input', `${field} needs 1 to ${max} characters`);
  return clean;
}
const slugOf = (value) => value.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-+|-+$/g, '');
const number = (body, field, min) => {
  if (!Number.isInteger(body?.[field]) || body[field] < min || body[field] > 99999) throw bad('bad_number', `${field} must be a whole number from ${min}`);
  return body[field];
};

function readArticle(body) {
  const title = text(body, 'title', 120);
  const category = text(body, 'category', 40);
  const slug = body.slug === undefined || body.slug === '' ? slugOf(title) : body.slug;
  if (typeof slug !== 'string' || slug.length > 80 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw bad('bad_slug', 'The address needs 1 to 80 characters: a to z, 0 to 9 and single hyphens');
  if (!slugOf(category)) throw bad('bad_category', 'The category needs at least one letter from a to z or a digit');
  return { title, slug, category, description: text(body, 'description', 200), body: text(body, 'body', MAX_BODY, true) };
}
const readMarkdown = (body) => text(body, 'body', MAX_BODY, true);
const readBase = (body) => number(body, 'base', 1);
const readRestore = (body) => ({ from: number(body, 'from', 1), base: number(body, 'base', 1) });
const readPublish = (body) => ({ version: number(body, 'version', 1), release: number(body, 'release', 0) });
const readUnpublish = (body) => ({ version: 0, release: number(body, 'release', 0) });

const searchForm = (value) => value.normalize('NFC').toLowerCase().normalize('NFC');
// Never fails: a visitor who types something odd gets a page, not an error.
function readSearch(params) {
  const q = (params.get('q') || '').toWellFormed().slice(0, 100).replace(/[\p{Cc}\s]+/gu, ' ').trim();
  // Only letters, marks and digits may get into a query.
  const words = [...new Set(searchForm(q).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean))].slice(0, 4);
  return { q, words };
}
module.exports = { readArticle, readMarkdown, readBase, readRestore, readPublish, readUnpublish, readSearch, searchForm, slugOf, MAX_BODY };
