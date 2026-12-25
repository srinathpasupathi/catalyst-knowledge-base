'use strict';
// Usage: node test/preview.js [port]. The app with the stand-in for Catalyst. Nothing is saved.
const { start, ANNA } = require('./helpers');
(async () => {
  const port = Number(process.argv[2] || 3400);
  const site = `http://127.0.0.1:${port}/server/knowledge_base`;
  const app = await start({ port, site });
  const staff = async (where, body) => (await app.call('POST', where, { key: ANNA, body })).json;
  const add = async (title, category, description, body, publish = true) => {
    const { id } = await staff('/staff/articles', { title, category, description, body });
    if (publish) await staff(`/staff/articles/${id}/publish`, { version: 1, release: 0 });
  };
  await add('Reset your password', 'Account', 'How to get a new password by email.', 'Open **Sign in** and choose *Forgot password*.\n\n# If no email arrives\n\n1. Look in the spam folder.\n2. Wait five minutes.\n3. [Change your address](/a/change-your-email-address).\n\n```\nsome-very-long-command --with-a-long-option=value --and-another-long-option=value --and-more\n```\n\n| Plan | Price | Something wide |\n|---|---|---|\n| Small | 5 | aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |\n\n> A quote.\n\n<script>alert(1)</script>');
  await add('Change your email address', 'Account', 'Where to change the address of your account.', 'Open the settings.');
  await add('Brew green tea', 'Tea', 'Which temperature green tea needs.', 'About 75 degrees.');
  await add('Not ready yet', 'Tea', 'A draft.', 'Draft.', false);
  console.log(`${site} and ${site}/staff, staff key ${ANNA}`);
})();
