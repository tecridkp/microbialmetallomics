'use strict';
// Tier 1 checkout: enrollment form, server-side prices, add-on, live-payment flag, webhooks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHmac } = require('node:crypto');
const { createHandler } = require('../api/courses.js');
const { createMemoryStore, paths } = require('../api/_course-lib/store.cjs');
const stripeLib = require('../api/_course-lib/stripe.cjs');
const catalogLib = require('../api/_course-lib/catalog.cjs');

const ROOT = path.join(__dirname, '..');
const SECRET = 'test-secret-'.padEnd(48, 'x');
const T0 = Date.UTC(2026, 11, 30, 12, 0, 0);
const PDF = Buffer.from('%PDF-1.4 companion-fixture');

function setup(extraEnv = {}, { nowMs = T0, fetchImpl, blobGet } = {}) {
  const store = createMemoryStore();
  const env = { COURSES_SESSION_SECRET: SECRET, ...extraEnv };
  const clock = { t: nowMs };
  const calls = [];
  const handler = createHandler({
    env,
    store,
    now: () => clock.t,
    blobGet: blobGet || (async () => ({ stream: { async *[Symbol.asyncIterator]() { yield PDF; } } })),
    fetchImpl: fetchImpl || (async (url, opts) => {
      calls.push({ url, opts });
      throw new Error('network disabled in tests');
    }),
  });
  return { store, env, clock, handler, calls };
}

function call(handler, { method = 'GET', action, query = {}, body, headers = {}, cookie } = {}) {
  const qs = new URLSearchParams({ action, ...query }).toString();
  const req = {
    method,
    url: '/api/courses?' + qs,
    headers: {
      host: 'microbialmetallomics.com',
      ...(body !== undefined ? { 'content-type': headers['content-type'] || 'application/json' } : {}),
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
  };
  if (body !== undefined) req.body = typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise(resolve => {
    const chunks = [];
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(b) {
        const buf = Buffer.isBuffer(b) ? b : Buffer.from(String(b || ''));
        resolve({ status: this.statusCode, headers: this.headers, buf, body: buf.toString('utf8'), json: () => JSON.parse(buf.toString('utf8') || '{}') });
      },
    };
    handler(req, res);
  });
}

function cookieFrom(r) {
  const sc = r.headers['set-cookie'];
  assert.ok(sc, 'expected Set-Cookie');
  return sc.split(';')[0];
}

function sign(secret, payload, t) {
  return 't=' + t + ',v1=' + createHmac('sha256', secret).update(t + '.' + payload).digest('hex');
}

test('enrollment card collects certificate name and buyer email', () => {
  const html = fs.readFileSync(path.join(ROOT, 'courses/foundations.html'), 'utf8');
  assert.match(html, /data-course-form="checkout"/);
  assert.match(html, /name="name"/);
  assert.match(html, /name="email"/);
  assert.match(html, /Name for the certificate/);
  assert.match(html, /Email address/);
  assert.match(html, /Enroll in Tier 1/);
  assert.match(html, /companion digital Volume 1 textbook for \$140/);
  const js = fs.readFileSync(path.join(ROOT, 'assets/courses.js'), 'utf8');
  assert.match(js, /kind === 'checkout'/);
  assert.match(js, /data\.companionTextbook = !!data\.companionTextbook/);
  assert.doesNotMatch(js, /data-checkout-start/);
});

test('checkout form submission requires email and name, then starts a session', async () => {
  const ctx = setup();
  const missing = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', companionTextbook: false } });
  assert.equal(missing.status, 400);
  assert.equal(missing.json().message, 'Enter a valid email address.');
  const noName = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'buyer@example.org' } });
  assert.equal(noName.status, 400);
  assert.match(noName.json().message, /name to appear on the certificate/);
  const form = await call(ctx.handler, {
    method: 'POST',
    action: 'checkout',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'action=checkout&tier=foundations&name=Ada+Learner&email=Ada%40Example.org&companionTextbook=on',
  });
  assert.equal(form.status, 200, form.body);
  assert.equal(form.json().totalUsd, 249 + 140);
  const rec = await ctx.store.getJson(paths.checkout(form.json().sessionId));
  assert.equal(rec.email, 'ada@example.org');
  assert.equal(rec.name, 'Ada Learner');
  assert.equal(rec.companionTextbook, true);
});

test('server-side price is 249 through January 31, 2027 and 349 from February 1, 2027', async () => {
  const founding = setup({}, { nowMs: Date.UTC(2027, 0, 31, 23, 59, 59) });
  const a = await call(founding.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'a@example.org', name: 'Ada Learner', amountUsd: 1 } });
  assert.equal(a.status, 200, a.body);
  assert.equal(a.json().totalUsd, 249);
  assert.equal(a.json().pricePhase, 'founding');
  const standard = setup({}, { nowMs: Date.UTC(2027, 1, 1, 0, 0, 0) });
  const b = await call(standard.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'b@example.org', name: 'Ada Learner', amountUsd: 1 } });
  assert.equal(b.status, 200, b.body);
  assert.equal(b.json().totalUsd, 349);
  assert.equal(b.json().pricePhase, 'standard');
  const catalog = catalogLib.loadCatalog();
  const tier = catalogLib.tierById(catalog, 'foundations');
  assert.equal(stripeLib.buildLineItems(catalog, tier, {}, Date.UTC(2027, 0, 31, 23, 59)).totalUsd, 249);
  assert.equal(stripeLib.buildLineItems(catalog, tier, {}, Date.UTC(2027, 1, 1)).totalUsd, 349);
});

test('optional Volume 1 add-on adds 140 and is granted after payment', async () => {
  const ctx = setup();
  const without = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'plain@example.org', name: 'Ada Learner' } });
  assert.equal(without.json().totalUsd, 249);
  const withAddon = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'addon@example.org', name: 'Ada Learner', companionTextbook: true } });
  assert.equal(withAddon.json().totalUsd, 389);
  const done = await call(ctx.handler, { method: 'POST', action: 'mock-complete', body: { sessionId: withAddon.json().sessionId } });
  assert.equal(done.status, 200, done.body);
  const cookie = cookieFrom(done);
  const progress = await call(ctx.handler, { action: 'progress', cookie });
  assert.equal(progress.json().companionTextbook, true);
  const file = await call(ctx.handler, { action: 'companion-textbook', cookie });
  assert.equal(file.status, 200, file.body.slice(0, 80));
  assert.equal(file.headers['content-type'], 'application/pdf');
  assert.equal(file.buf.slice(0, 5).toString(), '%PDF-');
  const plainDone = await call(ctx.handler, { method: 'POST', action: 'mock-complete', body: { sessionId: without.json().sessionId } });
  const denied = await call(ctx.handler, { action: 'companion-textbook', cookie: cookieFrom(plainDone) });
  assert.equal(denied.status, 403);
});

test('live payments stay off by default and cannot create a live charge', async () => {
  assert.equal(stripeLib.livePaymentsEnabled({}), false);
  assert.equal(stripeLib.checkoutMode({}), 'mock');
  const liveKey = ['sk', 'live', 'notarealkey'].join('_');
  let contacted = false;
  const blocked = setup({
    COURSES_CHECKOUT_MODE: 'stripe_live',
    STRIPE_SECRET_KEY: liveKey,
  }, {
    fetchImpl: async () => { contacted = true; throw new Error('live Stripe must not be contacted'); },
  });
  const refused = await call(blocked.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'live@example.org', name: 'Ada Learner' } });
  assert.equal(refused.status, 503);
  assert.equal(refused.json().message, 'Live payments are not enabled.');
  assert.equal(contacted, false);
  const config = await call(blocked.handler, { action: 'config' });
  assert.equal(config.json().livePaymentsEnabled, false);

  const testModeLiveKey = setup({ COURSES_CHECKOUT_MODE: 'stripe_test', STRIPE_SECRET_KEY: liveKey });
  const testRefused = await call(testModeLiveKey.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'live@example.org', name: 'Ada Learner' } });
  assert.equal(testRefused.status, 503);
});

test('stripe_test checkout sends server-side prices and buyer email to Stripe', async () => {
  const seen = [];
  const ctx = setup({
    COURSES_CHECKOUT_MODE: 'stripe_test',
    STRIPE_SECRET_KEY: ['sk', 'test', 'notarealkey'].join('_'),
  }, {
    fetchImpl: async (url, opts) => {
      seen.push({ url, body: opts && opts.body });
      return { ok: true, json: async () => ({ id: 'cs_test_checkout123456', url: 'https://checkout.stripe.com/c/pay/cs_test_checkout123456' }) };
    },
  });
  const r = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'buyer@example.org', name: 'Ada Learner', companionTextbook: true } });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json().mode, 'stripe_test');
  assert.equal(r.json().totalUsd, 389);
  assert.equal(seen.length, 1);
  const params = new URLSearchParams(seen[0].body);
  assert.equal(params.get('customer_email'), 'buyer@example.org');
  assert.equal(params.get('line_items[0][price_data][unit_amount]'), '24900');
  assert.equal(params.get('line_items[1][price_data][unit_amount]'), '14000');
  assert.equal(params.get('success_url'), 'https://microbialmetallomics.com/api/courses/checkout-return?session_id={CHECKOUT_SESSION_ID}');
});

test('webhook verifies signatures, fulfills paid sessions once, and grants the add-on', async () => {
  const whSecret = 'whsec_test_secret';
  const ctx = setup({ COURSES_STRIPE_WEBHOOK_SECRET: whSecret });
  const created = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'hook@example.org', name: 'Hook Learner', companionTextbook: true } });
  const sid = created.json().sessionId;
  const event = JSON.stringify({
    id: 'evt_test_checkout_1',
    type: 'checkout.session.completed',
    livemode: false,
    data: { object: { id: sid, payment_status: 'paid', amount_total: 38900 } },
  });
  const bad = await call(ctx.handler, { method: 'POST', action: 'webhook', body: event, headers: { 'stripe-signature': 't=1,v1=deadbeef' } });
  assert.equal(bad.status, 400);
  const t = Math.floor(T0 / 1000);
  const ok = await call(ctx.handler, { method: 'POST', action: 'webhook', body: event, headers: { 'stripe-signature': sign(whSecret, event, t) } });
  assert.equal(ok.status, 200, ok.body);
  assert.equal(ok.json().duplicate, false);
  const rec = await ctx.store.getJson(paths.checkout(sid));
  assert.equal(rec.status, 'complete');
  const learner = await ctx.store.getJson(paths.learner(rec.learnerId));
  assert.equal(learner.enrolled, true);
  assert.equal(learner.companionTextbook, true);
  assert.equal(learner.name, 'Hook Learner');
  const dup = await call(ctx.handler, { method: 'POST', action: 'webhook', body: event, headers: { 'stripe-signature': sign(whSecret, event, t) } });
  assert.equal(dup.json().duplicate, true);
  const other = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'other@example.org', name: 'Other Learner' } });
  const badAmount = JSON.stringify({
    id: 'evt_test_checkout_3',
    type: 'checkout.session.completed',
    data: { object: { id: other.json().sessionId, payment_status: 'paid', amount_total: 100 } },
  });
  const ignored = await call(ctx.handler, { method: 'POST', action: 'webhook', body: badAmount, headers: { 'stripe-signature': sign(whSecret, badAmount, t) } });
  assert.equal(ignored.status, 200);
  assert.equal((await ctx.store.getJson(paths.checkout(other.json().sessionId))).status, 'pending');
});

test('live webhook is not fulfilled while the live payments flag is off', async () => {
  const whSecret = 'whsec_test_secret';
  const ctx = setup({ COURSES_STRIPE_WEBHOOK_SECRET: whSecret });
  const created = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'hook@example.org', name: 'Hook Learner' } });
  const event = JSON.stringify({
    id: 'evt_live_blocked',
    type: 'checkout.session.completed',
    livemode: true,
    data: { object: { id: created.json().sessionId, payment_status: 'paid', amount_total: 24900 } },
  });
  const t = Math.floor(T0 / 1000);
  const blocked = await call(ctx.handler, { method: 'POST', action: 'webhook', body: event, headers: { 'stripe-signature': sign(whSecret, event, t) } });
  assert.equal(blocked.status, 503);
  assert.equal((await ctx.store.getJson(paths.checkout(created.json().sessionId))).status, 'pending');
});
