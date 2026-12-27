'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHandler } = require('../api/courses.js');
const { createMemoryStore, paths } = require('../api/_course-lib/store.cjs');
const catalogLib = require('../api/_course-lib/catalog.cjs');
const assessment = require('../api/_course-lib/assessment.cjs');
const stripeLib = require('../api/_course-lib/stripe.cjs');

const ROOT = path.join(__dirname, '..');
// The real bank and paid modules live in private storage, never in the public repository.
// Point COURSES_PRIVATE_SEED_DIR at a local private copy to run the real-bank checks.
const SEED_DIR = process.env.COURSES_PRIVATE_SEED_DIR ? path.resolve(process.env.COURSES_PRIVATE_SEED_DIR) : path.join(ROOT, 'private-blob-seed');
const REAL_KEY_PATH = path.join(SEED_DIR, 'courses/keys/foundations/key.json');
const HAVE_SEED = fs.existsSync(REAL_KEY_PATH);
const REAL_KEY = HAVE_SEED ? JSON.parse(fs.readFileSync(REAL_KEY_PATH, 'utf8')) : require('./fixtures/courses/foundations-key.fixture.json');
if (!process.env.COURSES_PRIVATE_SEED_DIR && HAVE_SEED) process.env.COURSES_PRIVATE_SEED_DIR = SEED_DIR;
const seedTest = HAVE_SEED ? test : test.skip;
const SECRET = 'test-secret-'.padEnd(48, 'x');
const T0 = Date.UTC(2026, 11, 30, 12, 0, 0);

function setup(seed = {}) {
  const store = createMemoryStore(seed);
  const env = { COURSES_SESSION_SECRET: SECRET };
  const handler = createHandler({ env, store, now: () => T0, fetchImpl: async () => { throw new Error('network disabled in tests'); } });
  return { store, handler };
}

function call(handler, { method = 'GET', action, query = {}, body, cookie } = {}) {
  const qs = new URLSearchParams({ action, ...query }).toString();
  const req = { method, url: '/api/courses?' + qs, headers: { host: 'microbialmetallomics.com', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) } };
  if (body !== undefined) req.body = JSON.stringify(body);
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

async function enrolledLearner(ctx) {
  const c = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'tier1@example.org', name: 'Ada Learner' } });
  assert.equal(c.status, 200, c.body);
  const m = await call(ctx.handler, { method: 'POST', action: 'mock-complete', body: { sessionId: c.json().sessionId } });
  assert.equal(m.status, 200, m.body);
  return cookieFrom(m);
}

test('locked companion add-on is 140 and standalone textbook retail stays 180', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'course-src/catalog.json'), 'utf8'));
  assert.equal(catalog.pricing.companionTextbookAddOnUsd, 140);
  assert.equal(catalog.pricing.companionTextbookRetailUsd, 180);
  assert.equal(stripeLib.COMPANION_ADDON_USD, 140);
  const tier = catalog.tiers.find(t => t.id === 'foundations');
  const without = stripeLib.buildLineItems(catalog, tier, { companionTextbook: false }, T0);
  const withAddon = stripeLib.buildLineItems(catalog, tier, { companionTextbook: true }, T0);
  assert.equal(without.totalUsd, 249);
  assert.equal(withAddon.totalUsd, 249 + 140);
  assert.equal(withAddon.items[1].amountUsd, 140);
});

test('every tier page states the optional 140 dollar companion add-on', () => {
  const pages = ['courses.html', 'courses/foundations.html', 'courses/clinical-translational.html', 'courses/systems-disease-signatures.html', 'courses/research-seminar.html'];
  for (const rel of pages) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(text, /\$140/, rel);
  }
  for (const rel of ['courses.html', 'courses/clinical-translational.html', 'courses/systems-disease-signatures.html', 'courses/research-seminar.html']) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(text, /\$180/, rel);
  }
});

test('checkout with companion add-on records total 249 plus 140', async () => {
  const ctx = setup();
  const r = await call(ctx.handler, { method: 'POST', action: 'checkout', body: { tier: 'foundations', email: 'addon@example.org', name: 'Ada Learner', companionTextbook: true } });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json().totalUsd, 389);
  assert.equal(r.json().mode, 'mock');
});

seedTest('paid modules require enrollment and are not in public HTML', async () => {
  const ctx = setup();
  const anon = await call(ctx.handler, { action: 'module', query: { tier: 'foundations', module: '1.2' } });
  assert.equal(anon.status, 401);
  const cookie = await enrolledLearner(ctx);
  for (const id of ['1.2', '1.3', '1.4', '1.5']) {
    const r = await call(ctx.handler, { action: 'module', query: { tier: 'foundations', module: id }, cookie });
    assert.equal(r.status, 200, r.body);
    const mod = r.json().module;
    assert.equal(mod.moduleId, id);
    assert.ok(mod.sections.length >= 3);
    assert.ok(mod.objectives.length >= 4);
  }
  const marker = 'Most bacteria and fungi acquire iron with siderophores';
  const publicRoots = ['courses.html', 'assets/courses.js'];
  const walk = dir => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (/\.(html|js|css|json)$/.test(name)) publicRoots.push(path.relative(ROOT, p));
    }
  };
  walk(path.join(ROOT, 'courses'));
  for (const rel of publicRoots) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(text.includes(marker), false, rel + ' leaked paid module text');
    assert.equal(text.includes('femtomolar zinc sensors'), false, rel + ' leaked paid module text');
  }
});

seedTest('workbook download requires enrollment and returns a PDF', async () => {
  const ctx = setup();
  const anon = await call(ctx.handler, { action: 'workbook', query: { tier: 'foundations' } });
  assert.equal(anon.status, 401);
  const cookie = await enrolledLearner(ctx);
  const r = await call(ctx.handler, { action: 'workbook', query: { tier: 'foundations' }, cookie });
  assert.equal(r.status, 200, r.body.slice(0, 200));
  assert.equal(r.headers['content-type'], 'application/pdf');
  assert.equal(r.buf.slice(0, 5).toString(), '%PDF-');
});

seedTest('Tier 1 post-test bank has at least 25 mapped items with rationales and stays private', async () => {
  assert.ok(REAL_KEY.items.length >= 25);
  assert.equal(REAL_KEY.tier, 'foundations');
  const modules = new Set(REAL_KEY.items.map(i => i.module));
  for (const m of ['1.1', '1.2', '1.3', '1.4', '1.5']) assert.ok(modules.has(m), m);
  const objectives = new Set(REAL_KEY.items.map(i => i.objectiveId));
  assert.ok(objectives.size >= 20);
  for (const item of REAL_KEY.items) {
    assert.ok(item.objectiveId);
    assert.ok(item.rationale && item.rationale.length > 20);
    assert.ok(item.options.some(o => o.id === item.answer));
  }
  assert.equal(assessment.validateKey(REAL_KEY, 'foundations').length, 0);
  const ignore = fs.readFileSync(path.join(ROOT, '.vercelignore'), 'utf8');
  assert.match(ignore, /private-blob-seed\//);
  const pub = assessment.publicItems(REAL_KEY);
  assert.equal(JSON.stringify(pub).includes('rationale'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(pub[0], 'answer'), false);
  const client = fs.readFileSync(path.join(ROOT, 'assets/courses.js'), 'utf8');
  assert.equal(client.includes(REAL_KEY.items[0].rationale), false);
  assert.equal(client.includes('key.json'), false);
});

test('assessment serves prompts without answers from the real bank', async () => {
  const ctx = setup({ [paths.key('foundations')]: REAL_KEY });
  const cookie = await enrolledLearner(ctx);
  for (const id of ['1.1', '1.2', '1.3', '1.4', '1.5']) {
    await call(ctx.handler, { method: 'POST', action: 'lesson-complete', cookie, body: { moduleId: id } });
  }
  const r = await call(ctx.handler, { action: 'assessment', query: { tier: 'foundations' }, cookie });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json().items.length, REAL_KEY.items.length);
  assert.equal(r.body.includes('"answer"'), false);
  assert.equal(r.body.includes('"rationale"'), false);
});

test('certificate PDF is issued only after completion and carries the locked disclosure', async () => {
  const ctx = setup({ [paths.key('foundations')]: REAL_KEY });
  const cookie = await enrolledLearner(ctx);
  const early = await call(ctx.handler, { action: 'certificate-pdf', cookie });
  assert.equal(early.status, 404);
  for (const id of ['1.1', '1.2', '1.3', '1.4', '1.5']) {
    await call(ctx.handler, { method: 'POST', action: 'lesson-complete', cookie, body: { moduleId: id } });
  }
  const answers = {};
  for (const item of REAL_KEY.items) answers[item.id] = item.answer;
  const graded = await call(ctx.handler, { method: 'POST', action: 'assessment-submit', cookie, body: { answers } });
  assert.equal(graded.status, 200, graded.body);
  assert.equal(graded.json().passed, true);
  const ev = await call(ctx.handler, { method: 'POST', action: 'evaluation', cookie, body: { objectivesMet: 5, commercialBiasFree: 5, intendedApplication: 'Teaching and research review.' } });
  assert.equal(ev.status, 200, ev.body);
  const issued = await call(ctx.handler, { method: 'POST', action: 'certificate', cookie, body: {} });
  assert.equal(issued.status, 200, issued.body);
  const pdf = await call(ctx.handler, { action: 'certificate-pdf', cookie });
  assert.equal(pdf.status, 200, pdf.body.slice(0, 120));
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.equal(pdf.buf.slice(0, 5).toString(), '%PDF-');
  const text = pdf.buf.toString('latin1');
  assert.match(text, /Ada Learner/);
  assert.match(text, /ICS-MM-/);
  assert.match(text, /December 30, 2026/);
  assert.match(text, /ICS Certificate of Completion/);
  assert.match(text, /This course offers no CME, CEU, or other accredited continuing education credit/);
  const html = await call(ctx.handler, { action: 'certificate-file', cookie });
  assert.equal(html.status, 200);
  assert.match(html.body, /Ada Learner/);
});
