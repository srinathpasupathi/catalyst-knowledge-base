'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { installFakeHttps, CATALYST_HEADERS } = require('./fake-https');
const { createFake, schemaFromReadme } = require('./fake-catalyst');
const ANNA = 'test-key-of-anna-1234567890';
const BEN = 'test-key-of-ben-1234567890';
const SITE = 'https://help.example.com/server/knowledge_base';
const hash = (t) => createHash('sha256').update(t).digest('hex');
const schema = schemaFromReadme(fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8'));

async function start({ port = 0, site = SITE } = {}) {
  process.env.KB_STAFF_KEYS = `anna:${hash(ANNA)},ben:${hash(BEN)},zoe:${hash('')},max:${hash('short')}`;
  Object.assign(process.env, { KB_SITE_URL: site, KB_SITE_NAME: 'Tea & Co help', KB_SITE_TEXT: 'Answers about tea' });
  const app = { fake: createFake(schema) };
  const net = installFakeHttps((c) => app.fake.respond(c));
  const handler = require('../functions/knowledge_base');
  // Catalyst adds these headers to each request and cuts the name of the function off the path.
  const server = http.createServer((req, res) => {
    Object.assign(req.headers, CATALYST_HEADERS);
    req.url = req.url.replace(/^\/server\/knowledge_base/, '') || '/';
    return handler(req, res);
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  app.url = `http://127.0.0.1:${server.address().port}`;
  app.net = net;
  app.reset = () => { app.fake = createFake(schema); net.calls.length = 0; };
  app.stop = () => { net.restore(); server.closeAllConnections(); server.close(); };
  app.call = async (method, where, { body, key, raw, headers } = {}) => {
    const r = await fetch(app.url + where, { method, redirect: 'manual', body: raw ?? (body && JSON.stringify(body)), headers: { ...(key && { 'x-staff-key': key }), ...headers } });
    const text = await r.text();
    return { status: r.status, headers: r.headers, text, json: /application\/json/.test(r.headers.get('content-type')) ? JSON.parse(text) : null };
  };
  return app;
}
module.exports = { start, schema, ANNA, BEN, SITE };
