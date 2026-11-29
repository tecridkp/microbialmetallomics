const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler } = require('../lib/volume-download.cjs');

function run(handler, url) {
  return new Promise(resolve => {
    const headers = {}; const res = { statusCode: 0, setHeader: (k, v) => { headers[k.toLowerCase()] = v; },
      end: body => resolve({ status: res.statusCode, headers, body: String(body || '') }) };
    handler({ url }, res);
  });
}
const env = { STRIPE_SECRET_KEY: 'sk_test_x' };
const stripe = session => async () => ({ ok: true, json: async () => session });
const good = { status: 'complete', payment_status: 'paid', payment_link: 'plink_1UhBoFIFZvqbznGsa1o5de1A' };

test('no session -> purchase not found 200', async () => {
  const r = await run(createHandler({ env, fetchImpl: async () => { throw new Error('should not call'); } }), '/volume-1/download');
  assert.equal(r.status, 200); assert.match(r.body, /Purchase not found/);
});
test('missing key -> purchase not found, no stripe call', async () => {
  const r = await run(createHandler({ env: {}, fetchImpl: async () => { throw new Error('no'); } }), '/volume-1/download?session_id=cs_live_abcdefghijkl');
  assert.match(r.body, /Purchase not found/);
});
test('unpaid / wrong product / open -> not found', async () => {
  for (const s of [{ ...good, payment_status: 'unpaid' }, { ...good, payment_link: 'plink_other' }, { ...good, status: 'open' }]) {
    const r = await run(createHandler({ env, fetchImpl: stripe(s) }), '/volume-1/download?session_id=cs_live_abcdefghijkl');
    assert.match(r.body, /Purchase not found/);
  }
});
test('paid and 100%-off comp both show download page', async () => {
  for (const s of [good, { ...good, payment_status: 'no_payment_required' }]) {
    const r = await run(createHandler({ env, fetchImpl: stripe(s) }), '/volume-1/download?session_id=cs_live_abcdefghijkl');
    assert.match(r.body, /Download the PDF/); assert.match(r.body, /file=1/);
  }
});
test('stripe 404 -> not found', async () => {
  const r = await run(createHandler({ env, fetchImpl: async () => ({ ok: false, status: 404 }) }), '/volume-1/download?session_id=cs_live_abcdefghijkl');
  assert.match(r.body, /Purchase not found/);
});
