const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../backend/server');
const { createContactStore } = require('../backend/contact-store');

test('missing production MongoDB configuration preserves web liveness but rejects contact writes', async () => {
  const store = createContactStore({ NODE_ENV: 'production', CONTACT_STORE: 'mongodb' });
  const server = createApp({ store }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(base + '/health');
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok' });
    assert.equal((await fetch(base + '/')).status, 200);
    assert.equal((await fetch(base + '/api/health')).status, 503);
    const contact = await fetch(base + '/api/contact', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Deployment QA', email: 'qa@example.com', message: 'Test unavailable production database.' })
    });
    assert.equal(contact.status, 503);
    assert.ok(!(await contact.text()).includes('MONGODB_URI'));
  } finally { await new Promise(resolve => server.close(resolve)); }
});
