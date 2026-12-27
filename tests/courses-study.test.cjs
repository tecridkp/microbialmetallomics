'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHandler } = require('../api/courses.js');
const { createMemoryStore, paths } = require('../api/_course-lib/store.cjs');

const SECRET = 'test-secret-'.padEnd(48, 'x');
const CODE = 'review-code-for-tests-only-0123456789';
const PAID = ['1.2', '1.3', '1.4', '1.5'];

function setup() {
  const seed = {};
  for (const id of PAID) {
    seed[paths.module('foundations', id)] = {
      tierId: 'foundations', moduleId: id,
      study: { moduleId: id, cards: [{ id: 'fixture-' + id, front: 'Private fixture ' + id, back: 'Private fixture feedback' }], prompts: [], diagram: null }
    };
  }
  seed[paths.learner('lrn_aaaaaaaaaaaaaaaaaaaaaaaa')] = { learnerId: 'lrn_aaaaaaaaaaaaaaaaaaaaaaaa', tier: 'clinical-translational', enrolled: true };
  const store = createMemoryStore(seed);
  const env = { COURSES_SESSION_SECRET: SECRET, COURSES_REVIEW_ACCESS_CODE: CODE, VERCEL_ENV: 'production' };
  return { store, handler: createHandler({ env, store }) };
}
function call(handler, { method = 'GET', query, body, cookie } = {}) {
  const req = { method, url: '/api/courses?' + query, headers: { host: 'microbialmetallomics.com', ...(cookie ? { cookie } : {}) } };
  if (body !== undefined) req.body = JSON.stringify(body);
  return new Promise(resolve => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { resolve({ status: this.statusCode, headers: this.headers, body: String(b || ''), json() { return JSON.parse(this.body || '{}'); } }); } };
    handler(req, res);
  });
}
async function login(handler) {
  const r = await call(handler, { method: 'POST', query: 'action=review-enroll', body: { name: 'Review Learner', email: 'review@example.org', accessCode: CODE } });
  assert.equal(r.status, 200, r.body);
  return r.headers['set-cookie'].split(';')[0];
}

test('Module 1.1 study deck is public and contains five to eight cards and three inline prompts', async () => {
  const { handler } = setup();
  const r = await call(handler, { query: 'action=study&tier=foundations&module=1.1' });
  assert.equal(r.status, 200);
  const s = r.json().study;
  assert.ok(s.cards.length >= 5 && s.cards.length <= 8);
  assert.equal(s.prompts.length, 3);
  const lesson = JSON.parse(fs.readFileSync(path.join(__dirname, '../course-src/lessons/foundations.json'), 'utf8'));
  for (const p of s.prompts) assert.ok(p.after >= 0 && p.after < lesson.sections.length - 1);
  const html = fs.readFileSync(path.join(__dirname, '../courses/foundations/lesson-1.html'), 'utf8');
  assert.equal((html.match(/data-recall-index=/g) || []).length, 3);
  assert.equal((html.match(/data-free-diagram/g) || []).length, 1);
});

test('paid study material and paid modules return 401 without a valid session', async () => {
  const { handler } = setup();
  for (const id of PAID) {
    for (const action of ['study', 'module']) {
      for (const cookie of [undefined, 'mm_course_session=invalid']) {
        const r = await call(handler, { query: 'action=' + action + '&tier=foundations&module=' + id, cookie });
        assert.equal(r.status, 401, action + ' ' + id);
        assert.equal(r.body.includes('Private fixture'), false);
        assert.equal(r.headers['cache-control'], 'private, no-store');
      }
    }
  }
  const missing = await call(handler, { query: 'action=study' });
  assert.equal(missing.status, 401);
});

test('review access opens paid study material from the private module object', async () => {
  const { handler, store } = setup();
  const cookie = await login(handler);
  for (const id of PAID) {
    const r = await call(handler, { query: 'action=study&tier=foundations&module=' + id, cookie });
    assert.equal(r.status, 200, r.body);
    assert.equal(r.json().study.moduleId, id);
    const m = await call(handler, { query: 'action=module&tier=foundations&module=' + id, cookie });
    assert.equal(m.status, 200);
    assert.deepEqual(m.json().module.study, r.json().study);
  }
  assert.equal((await call(handler, { query: 'action=study&tier=clinical-translational&module=1.2', cookie })).status, 403);
  assert.equal((await call(handler, { query: 'action=study&tier=foundations&module=../1.2', cookie })).status, 400);

  const auth = require('../api/_course-lib/auth.cjs');
  const other = auth.sessionCookie(auth.issueSession(SECRET, 'lrn_aaaaaaaaaaaaaaaaaaaaaaaa', Date.now()), { secure: false }).split(';')[0];
  assert.equal((await call(handler, { query: 'action=study&tier=foundations&module=1.2', cookie: other })).status, 403);

  await store.putJson(paths.module('foundations', '1.2'), { tierId: 'foundations', moduleId: '1.2' });
  assert.equal((await call(handler, { query: 'action=study&tier=foundations&module=1.2', cookie })).status, 503);
});
