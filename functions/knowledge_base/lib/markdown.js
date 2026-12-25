'use strict';
// Markdown to HTML. HTML in the source is shown as text, and only known kinds of links work.
const pkg = require('markdown-it');
const MarkdownIt = pkg.default || pkg;

const LINK = /^(https?:\/\/[^\s\\]+|mailto:[^\s\\]+|#[^\s\\]*|\/[ac]\/[a-z0-9-]+(#[^\s\\]*)?)$/i;
const IMAGE = /^https:\/\/[^\s\\]+$/i;

function createRenderer(base) {
  const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
  md.validateLink = (url) => LINK.test(url);
  const inner = (href) => (/^\/[ac]\//i.test(href) ? base + href : href);
  md.renderer.rules.link_open = (tokens, i, options, env, self) => {
    tokens[i].attrSet('href', inner(tokens[i].attrGet('href')));
    return self.renderToken(tokens, i, options);
  };
  const image = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, i, options, env, self) => {
    // Pictures load from https only. Anything else leaves its text.
    if (!IMAGE.test(tokens[i].attrGet('src'))) return md.utils.escapeHtml(tokens[i].content);
    tokens[i].attrSet('loading', 'lazy');
    return image(tokens, i, options, env, self);
  };
  // The page has the title as its only h1, so # in the text becomes h2.
  const heading = (tokens, i, options, env, self) => {
    tokens[i].tag = `h${Math.min(6, Number(tokens[i].tag.slice(1)) + 1)}`;
    return self.renderToken(tokens, i, options);
  };
  md.renderer.rules.heading_open = heading;
  md.renderer.rules.heading_close = heading;
  return (text) => md.render(text);
}
module.exports = { createRenderer };
