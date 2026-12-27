'use strict';
// Course API scaffold tests. DRAFT ONLY. Uses an in-memory private store; never calls Stripe or Vercel Blob.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHmac } = require('node:crypto');
const { createHandler } = require('../api/courses.js');
const { createMemoryStore, paths } = require('../api/_course-lib/store.cjs');
const catalogLib = require('../api/_course-lib/catalog.cjs');
const assessment = require('../api/_course-lib/assessment.cjs');

const ROOT = path.join(__dirname, '..');
const KEY = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/courses/foundations-key.fixture.json'), 'utf8'));
const SECRET = 'test-secret-'.padEnd(48, 'x');
const T0 = Date.UTC(2026, 11, 30, 12, 0, 0);

function setup(extraEnv = {}, seed = {}) {
  const store = createMemoryStore({ [paths.key('foundations')]: KEY, ...seed });
  const env = { COURSES_SESSION_SECRET: SECRET, ...extraEnv };
  const clock = { t: T0 };
  const handler = createHandler({ env, store, now: () => clock.t, fetchImpl: async () => { throw new Error('network disabled in tests'); } });
  return { store, env, clock, handler };
}

function call(handler, { method = 'GET', action, query = {}, body, headers = {}, cookie } = {}) {
  const qs = new URLSearchParams({ action, ...query }).toString();
  const req = { method, url: '/api/courses?' + qs, headers: { host: 'microbialmetallomics.com', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers } };
  if (body !== undefined) req.body = typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise(resolve => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { resolve({ status: this.statusCode, headers: this.headers, body: String(b || ''), json: () => JSON.parse(String(b || '{}')) }); } };
    handler(req, res);
  });
}

function cookieFrom(r) {
  const sc = r.headers['set-cookie'];
  assert.ok(sc, 'expected Set-Cookie');
  return sc.split(';')[0];
}

async function enrolledLearner(ctx, email = 'learner@example.org') {
  const c = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email, name: 'Test Learner' } });
  assert.equal(c.status, 200, c.body);
  const m = await call(ctx.handler, { method: 'POST', action: 'mock-complete', body: { sessionId: c.json().sessionId } });
  assert.equal(m.status, 200, m.body);
  return { cookie: cookieFrom(m), sessionId: c.json().sessionId };
}

async function completeLessons(ctx, cookie) {
  for (const id of ['1.1', '1.2', '1.3', '1.4', '1.5']) {
    const r = await call(ctx.handler, { method: 'POST', action: 'lesson-complete', cookie, body: { moduleId: id } });
    assert.equal(r.status, 200, r.body);
  }
}

function answersWithCorrect(n) {
  const out = {};
  KEY.items.forEach((item, i) => {
    out[item.id] = i < n ? item.answer : item.options.find(o => o.id !== item.answer).id;
  });
  return out;
}

test('catalog and config report credentialMode ics_completion and locked prices', async () => {
  const ctx = setup();
  const r = await call(ctx.handler, { action: 'catalog' });
  assert.equal(r.status, 200);
  const j = r.json();
  assert.equal(j.credentialMode, 'ics_completion');
  assert.deepEqual(j.tiers.map(t => [t.id, t.priceFoundingUsd, t.priceStandardUsd, t.purchasable]), [
    ['foundations', 249, 349, true], ['clinical-translational', 495, 695, false], ['systems-disease-signatures', 795, 1095, false], ['research-seminar', 1295, 1695, false]]);
  assert.equal(j.bundle.priceFoundingUsd, 2195);
  assert.equal(j.bundle.priceStandardUsd, 2995);
  assert.ok(j.disclosure.includes(catalogLib.DISCLOSURE.paragraphs[1]));
  const c = await call(ctx.handler, { action: 'config' });
  assert.equal(c.json().checkoutMode, 'mock');
  assert.equal(c.json().passThresholdPercent, 80);
});

test('catalog with wrong credentialMode makes the API refuse to serve', async () => {
  const bad = JSON.parse(fs.readFileSync(catalogLib.CATALOG_PATH, 'utf8'));
  bad.credentialMode = 'cme_pending';
  const tmp = path.join(require('node:os').tmpdir(), 'mm-bad-catalog-' + process.pid + '.json');
  fs.writeFileSync(tmp, JSON.stringify(bad));
  const store = createMemoryStore();
  const handler = createHandler({ env: { COURSES_SESSION_SECRET: SECRET }, store, catalogPath: tmp });
  const r = await call(handler, { action: 'catalog' });
  fs.unlinkSync(tmp);
  assert.equal(r.status, 503);
});

test('price switches from founding to standard on February 1, 2027', () => {
  const t = { priceFoundingUsd: 249, priceStandardUsd: 349 };
  assert.equal(catalogLib.priceFor(t, Date.UTC(2027, 0, 31, 23, 59)).amountUsd, 249);
  assert.equal(catalogLib.priceFor(t, Date.UTC(2027, 1, 1)).amountUsd, 349);
});

test('Tier 1 checkout creates a mock session and never calls the network', async () => {
  const ctx = setup();
  const r = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'a@example.org', name: 'Ada Learner', companionTextbook: true } });
  assert.equal(r.status, 200, r.body);
  const j = r.json();
  assert.equal(j.mode, 'mock');
  assert.match(j.sessionId, /^cs_test_mock/);
  assert.equal(j.totalUsd, 249 + 140);
  assert.ok(j.disclosure.includes('This course offers no CME, CEU, or other accredited continuing education credit.'));
});

test('stripe_test mode refuses live keys', async () => {
  const ctx = setup({ COURSES_CHECKOUT_MODE: 'stripe_test', STRIPE_SECRET_KEY: ['sk', 'live', 'notarealkey'].join('_') });
  const r = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'a@example.org', name: 'Ada Learner' } });
  assert.equal(r.status, 503);
});

test('Tiers 2 to 4 and the bundle cannot be checked out', async () => {
  const ctx = setup();
  for (const tier of ['clinical-translational', 'systems-disease-signatures', 'research-seminar', 'full-track-bundle']) {
    const r = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier, email: 'a@example.org', name: 'Ada Learner' } });
    assert.ok([400, 409].includes(r.status), tier + ' ' + r.status);
    if (tier !== 'full-track-bundle') assert.equal(r.status, 409);
  }
});

test('waitlist intake for Tiers 2 and 3, application intake for Tier 4, stored privately', async () => {
  const ctx = setup();
  for (const tier of ['clinical-translational', 'systems-disease-signatures']) {
    const r = await call(ctx.handler, { method: 'POST', action: 'waitlist', body: { tier, name: 'Wait List', email: 'W@Example.org', consent: true } });
    assert.equal(r.status, 200, r.body);
    const rec = await ctx.store.getJson(paths.intake(tier, r.json().intakeId));
    assert.equal(rec.email, 'w@example.org');
    assert.equal(rec.kind, 'waitlist');
  }
  const a = await call(ctx.handler, { method: 'POST', action: 'application', body: { tier: 'research-seminar', name: 'Grad Student', email: 'g@example.org', consent: true, background: 'Doctoral research on metal homeostasis.' } });
  assert.equal(a.status, 200, a.body);
  assert.equal((await ctx.store.getJson(paths.intake('research-seminar', a.json().intakeId))).kind, 'application');
  const wrong = await call(ctx.handler, { method: 'POST', action: 'waitlist', body: { tier: 'research-seminar', name: 'Grad Student', email: 'g@example.org', consent: true } });
  assert.equal(wrong.status, 409);
  const t1 = await call(ctx.handler, { method: 'POST', action: 'waitlist', body: { tier: 'foundations', name: 'Any Body', email: 'x@example.org', consent: true } });
  assert.equal(t1.status, 409);
  const bad = await call(ctx.handler, { method: 'POST', action: 'waitlist', body: { tier: 'clinical-translational', name: 'No Email', email: 'not-an-email', consent: true } });
  assert.equal(bad.status, 400);
  const noconsent = await call(ctx.handler, { method: 'POST', action: 'waitlist', body: { tier: 'clinical-translational', name: 'No Consent', email: 'n@example.org' } });
  assert.equal(noconsent.status, 400);
  // form-encoded fallback (no JavaScript)
  const form = await call(ctx.handler, { method: 'POST', action: 'waitlist', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'action=waitlist&tier=clinical-translational&name=Form+User&email=f%40example.org&consent=on' });
  assert.equal(form.status, 200, form.body);
});

test('post-test is locked until lessons are complete, and items never include answers', async () => {
  const ctx = setup();
  const anon = await call(ctx.handler, { action: 'assessment', query: { tier: 'foundations' } });
  assert.equal(anon.status, 401);
  const { cookie } = await enrolledLearner(ctx);
  const locked = await call(ctx.handler, { action: 'assessment', query: { tier: 'foundations' }, cookie });
  assert.equal(locked.status, 409);
  await completeLessons(ctx, cookie);
  const r = await call(ctx.handler, { action: 'assessment', query: { tier: 'foundations' }, cookie });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json().items.length, 10);
  assert.doesNotMatch(r.body, /"answer"|rationale|courses\/keys|key\.json/);
  for (const item of r.json().items) assert.deepEqual(Object.keys(item).sort(), ['id', 'options', 'prompt']);
});

test('server grading: 7/10 (70%) fails and 8/10 (80%) passes', async () => {
  const ctx = setup();
  const a = await enrolledLearner(ctx, 'seven@example.org');
  await completeLessons(ctx, a.cookie);
  const seven = await call(ctx.handler, { method: 'POST', action: 'assessment-submit', cookie: a.cookie, body: { answers: answersWithCorrect(7) } });
  assert.equal(seven.status, 200, seven.body);
  assert.equal(seven.json().correct, 7);
  assert.equal(seven.json().passed, false);
  const b = await enrolledLearner(ctx, 'eight@example.org');
  await completeLessons(ctx, b.cookie);
  const eight = await call(ctx.handler, { method: 'POST', action: 'assessment-submit', cookie: b.cookie, body: { answers: answersWithCorrect(8) } });
  assert.equal(eight.json().correct, 8);
  assert.equal(eight.json().scorePercent, 80);
  assert.equal(eight.json().passed, true);
  assert.equal(eight.json().review.length, 10);
});

test('grading threshold holds for a 25-item bank: 19/25 fails, 20/25 passes', () => {
  const key = { items: Array.from({ length: 25 }, (_, i) => ({ id: 'k' + i, answer: 'a', options: [{ id: 'a' }, { id: 'b' }] })) };
  const mk = n => Object.fromEntries(key.items.map((it, i) => [it.id, i < n ? 'a' : 'b']));
  assert.equal(assessment.grade(key, mk(19)).passed, false);
  assert.equal(assessment.grade(key, mk(20)).passed, true);
  assert.equal(assessment.grade(key, {}).passed, false);
});

test('evaluation gate: certificate blocked until post-test pass AND evaluation submitted', async () => {
  const ctx = setup();
  const { cookie } = await enrolledLearner(ctx, 'gate@example.org');
  await completeLessons(ctx, cookie);
  let r = await call(ctx.handler, { method: 'POST', action: 'certificate', cookie, body: {} });
  assert.equal(r.status, 409);
  assert.deepEqual(r.json().missing, ['post_test_80_percent', 'learner_evaluation']);
  const early = await call(ctx.handler, { method: 'POST', action: 'evaluation', cookie, body: { objectivesMet: 5, commercialBiasFree: 5, intendedApplication: 'Use in teaching research literacy.' } });
  assert.equal(early.status, 409);
  await call(ctx.handler, { method: 'POST', action: 'assessment-submit', cookie, body: { answers: answersWithCorrect(7) } });
  r = await call(ctx.handler, { method: 'POST', action: 'certificate', cookie, body: {} });
  assert.equal(r.status, 409);
  await call(ctx.handler, { method: 'POST', action: 'assessment-submit', cookie, body: { answers: answersWithCorrect(9) } });
  r = await call(ctx.handler, { method: 'POST', action: 'certificate', cookie, body: {} });
  assert.equal(r.status, 409, 'passed post-test but no evaluation must stay locked');
  assert.deepEqual(r.json().missing, ['learner_evaluation']);
  const invalid = await call(ctx.handler, { method: 'POST', action: 'evaluation', cookie, body: { objectivesMet: 9, commercialBiasFree: 5, intendedApplication: 'short' } });
  assert.equal(invalid.status, 400);
  const ev = await call(ctx.handler, { method: 'POST', action: 'evaluation', cookie, body: { objectivesMet: 4, commercialBiasFree: 5, intendedApplication: 'Apply evidence grading when reading metallomics papers.' } });
  assert.equal(ev.status, 200, ev.body);
  r = await call(ctx.handler, { method: 'POST', action: 'certificate', cookie, body: {} });
  assert.equal(r.status, 200, r.body);
  const cert = r.json().certificate;
  assert.match(cert.id, /^ICS-MM-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(cert.credentialMode, 'ics_completion');
  assert.equal(cert.learnerName, 'Test Learner');
  assert.ok(r.json().html.includes('This course offers no CME, CEU, or other accredited continuing education credit.'));
  assert.ok(!JSON.stringify(cert).includes('gate@example.org'), 'certificate record must not carry the learner email');
  const again = await call(ctx.handler, { method: 'POST', action: 'certificate', cookie, body: {} });
  assert.equal(again.json().certificate.id, cert.id, 'certificate issuance is idempotent');
  const file = await call(ctx.handler, { action: 'certificate-file', cookie });
  assert.equal(file.status, 200);
  assert.match(file.headers['content-type'], /text\/html/);
});

test('verify: valid, revoked, and unknown certificate IDs', async () => {
  const ctx = setup();
  const { cookie } = await enrolledLearner(ctx, 'verify@example.org');
  await completeLessons(ctx, cookie);
  await call(ctx.handler, { method: 'POST', action: 'assessment-submit', cookie, body: { answers: answersWithCorrect(10) } });
  await call(ctx.handler, { method: 'POST', action: 'evaluation', cookie, body: { objectivesMet: 5, commercialBiasFree: 5, intendedApplication: 'Support literature appraisal in the lab.' } });
  const issued = await call(ctx.handler, { method: 'POST', action: 'certificate', cookie, body: {} });
  const id = issued.json().certificate.id;
  const v = await call(ctx.handler, { action: 'verify', query: { id } });
  assert.equal(v.status, 200);
  assert.equal(v.json().found, true);
  assert.equal(v.json().status, 'valid');
  assert.equal(v.json().courseTitle, 'Tier 1: Foundations of Microbial Metallomics');
  assert.ok(!v.body.includes('verify@example.org'));
  const rec = await ctx.store.getJson(paths.certificate(id));
  rec.status = 'revoked';
  await ctx.store.putJson(paths.certificate(id), rec);
  const rv = await call(ctx.handler, { action: 'verify', query: { id } });
  assert.equal(rv.json().status, 'revoked');
  const unk = await call(ctx.handler, { action: 'verify', query: { id: 'ICS-MM-AAAA-AAAA-AAAA' } });
  assert.equal(unk.json().found, false);
  const junk = await call(ctx.handler, { action: 'verify', query: { id: '../../etc/passwd' } });
  assert.equal(junk.json().found, false);
});

test('magic-link recovery restores a session after a lost checkout redirect', async () => {
  const outbox = [];
  const ctx = setup();
  ctx.env.__draftOutbox = m => outbox.push(m);
  const { sessionId } = await enrolledLearner(ctx, 'lost@example.org');
  const rec = await call(ctx.handler, { method: 'POST', action: 'recover', body: { email: 'lost@example.org' } });
  assert.equal(rec.status, 200);
  assert.equal(outbox.length, 1);
  assert.ok(!('draftLink' in rec.json()), 'draft links are not exposed unless explicitly enabled');
  const token = new URL(outbox[0].link).searchParams.get('token');
  const confirm = await call(ctx.handler, { action: 'recover-confirm', query: { token } });
  assert.equal(confirm.status, 303);
  assert.equal(confirm.headers.location, '/courses/portal');
  const cookie = cookieFrom(confirm);
  assert.match(confirm.headers['set-cookie'], /HttpOnly/);
  const p = await call(ctx.handler, { action: 'progress', cookie });
  assert.equal(p.status, 200);
  const unknown = await call(ctx.handler, { method: 'POST', action: 'recover', body: { email: 'nobody@example.org' } });
  assert.equal(unknown.json().message, rec.json().message, 'recovery response does not reveal enrollment');
  const ret = await call(ctx.handler, { action: 'checkout-return', query: { session_id: sessionId } });
  assert.equal(ret.status, 303);
  ctx.clock.t += 31 * 60 * 1000;
  const expired = await call(ctx.handler, { action: 'recover-confirm', query: { token } });
  assert.equal(expired.status, 400);
});

test('webhook: rejects bad signatures and handles duplicate events idempotently', async () => {
  const whSecret = 'whsec_test_secret';
  const ctx = setup({ COURSES_STRIPE_WEBHOOK_SECRET: whSecret });
  const c = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'hook@example.org', name: 'Hook Learner' } });
  const sid = c.json().sessionId;
  const event = JSON.stringify({ id: 'evt_test_1', type: 'checkout.session.completed', data: { object: { id: sid, payment_status: 'paid' } } });
  const bad = await call(ctx.handler, { method: 'POST', action: 'webhook', body: event, headers: { 'stripe-signature': 't=1,v1=deadbeef' } });
  assert.equal(bad.status, 400);
  const t = Math.floor(T0 / 1000);
  const sig = 't=' + t + ',v1=' + createHmac('sha256', whSecret).update(t + '.' + event).digest('hex');
  const ok = await call(ctx.handler, { method: 'POST', action: 'webhook', body: event, headers: { 'stripe-signature': sig } });
  assert.equal(ok.status, 200, ok.body);
  assert.equal(ok.json().duplicate, false);
  const dup = await call(ctx.handler, { method: 'POST', action: 'webhook', body: event, headers: { 'stripe-signature': sig } });
  assert.equal(dup.json().duplicate, true);
  const rec = await ctx.store.getJson(paths.checkout(sid));
  assert.equal(rec.status, 'complete');
});

test('method, origin, action, and configuration guards', async () => {
  const ctx = setup();
  assert.equal((await call(ctx.handler, { method: 'GET', action: 'checkout' })).status, 405);
  assert.equal((await call(ctx.handler, { method: 'POST', action: 'verify', body: {} })).status, 405);
  assert.equal((await call(ctx.handler, { action: 'nope' })).status, 404);
  assert.equal((await call(ctx.handler, { action: 'catalog', headers: { origin: 'https://evil.example' } })).status, 403);
  const ok = await call(ctx.handler, { action: 'catalog', headers: { origin: 'https://microbialmetallomics.com' } });
  assert.equal(ok.headers['access-control-allow-origin'], 'https://microbialmetallomics.com');
  const noSecret = setup({ COURSES_SESSION_SECRET: '' });
  assert.equal((await call(noSecret.handler, { method: 'POST', action: 'waitlist', body: {} })).status, 503);
  const prod = setup({ VERCEL_ENV: 'production' });
  const c = await call(prod.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'p@example.org', name: 'Prod Learner' } });
  assert.equal((await call(prod.handler, { method: 'POST', action: 'mock-complete', body: { sessionId: c.json().sessionId } })).status, 404);
  // tampered cookie is rejected
  const { cookie } = await enrolledLearner(ctx, 'tamper@example.org');
  const tampered = cookie.slice(0, -2) + (cookie.endsWith('a') ? 'bb' : 'aa');
  assert.equal((await call(ctx.handler, { action: 'progress', cookie: tampered })).status, 401);
});

test('vercel.json keeps all 9 volume download rewrites and adds the courses rewrite', () => {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const vol = v.rewrites.filter(r => r.source.startsWith('/volume-')).map(r => r.source + ' -> ' + r.destination);
  assert.deepEqual(vol, [
    '/volume-1/download -> /api/volume-1-download', '/volume-7/download -> /api/volume-7-download',
    '/volume-5/download -> /api/volume-5-download', '/volume-8/download -> /api/volume-8-download',
    '/volume-2/download -> /api/volume-2-download', '/volume-4/download -> /api/volume-4-download',
    '/volume-11/download -> /api/volume-11-download', '/volume-9/download -> /api/volume-9-download',
    '/volume-10/download -> /api/volume-10-download']);
  assert.ok(v.rewrites.some(r => r.source === '/api/courses/:action' && r.destination === '/api/courses?action=:action'));
  for (const n of [1, 2, 4, 5, 7, 8, 9, 10, 11]) assert.ok(fs.existsSync(path.join(ROOT, 'api', 'volume-' + n + '-download.js')));
});

test('client JS and public course files contain no answer keys', () => {
  const files = ['assets/courses.js'];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(path.relative(ROOT, p)); } };
  walk(path.join(ROOT, 'courses'));
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(s, /"(answer|correct|rationale)"\s*:|data-answer|key\.json|courses\/keys\//i, f);
  }
});
