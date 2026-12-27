'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler } = require('../api/courses.js');
const { createMemoryStore, paths } = require('../api/_course-lib/store.cjs');

const SECRET = 'test-secret-'.padEnd(48, 'x');
const CODE = 'review-code-for-tests-only-0123456789';

function setup(extraEnv = {}, seed = {}) {
  const store = createMemoryStore(seed);
  const env = { COURSES_SESSION_SECRET: SECRET, VERCEL_ENV: 'production', ...extraEnv };
  return { store, handler: createHandler({ env, store }) };
}
function call(handler, { method = 'GET', action, body, cookie } = {}) {
  const req = { method, url: '/api/courses?action=' + action, headers: { host: 'microbialmetallomics.com', ...(cookie ? { cookie } : {}) } };
  if (body !== undefined) req.body = JSON.stringify(body);
  return new Promise(resolve => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { resolve({ status: this.statusCode, headers: this.headers, body: String(b || ''), json() { return JSON.parse(this.body || '{}'); } }); } };
    handler(req, res);
  });
}

test('review enrollment is disabled when no review code is configured', async () => {
  const ctx = setup();
  const cfg = await call(ctx.handler, { action: 'config' });
  assert.equal(cfg.json().reviewAccess, false);
  const r = await call(ctx.handler, { method: 'POST', action: 'review-enroll', body: { name: 'Review Learner', email: 'review@example.org', accessCode: CODE } });
  assert.equal(r.status, 404);
});

test('review enrollment rejects a wrong code and accepts the configured code in production', async () => {
  const ctx = setup({ COURSES_REVIEW_ACCESS_CODE: CODE });
  const cfg = await call(ctx.handler, { action: 'config' });
  assert.equal(cfg.json().reviewAccess, true);
  assert.equal(cfg.body.includes(CODE), false);
  const bad = await call(ctx.handler, { method: 'POST', action: 'review-enroll', body: { name: 'Review Learner', email: 'review@example.org', accessCode: 'wrong-code-wrong-code' } });
  assert.equal(bad.status, 403);
  assert.equal(bad.headers['set-cookie'], undefined);
  const ok = await call(ctx.handler, { method: 'POST', action: 'review-enroll', body: { name: 'Review Learner', email: 'review@example.org', accessCode: CODE } });
  assert.equal(ok.status, 200, ok.body);
  const cookie = ok.headers['set-cookie'].split(';')[0];
  const progress = await call(ctx.handler, { action: 'progress', cookie });
  assert.equal(progress.status, 200, progress.body);
  assert.equal(progress.json().tier, 'foundations');
});

test('mock completion stays disabled in production', async () => {
  const ctx = setup({ COURSES_REVIEW_ACCESS_CODE: CODE });
  const r = await call(ctx.handler, { method: 'POST', action: 'mock-complete', body: { sessionId: 'cs_test_mockx' } });
  assert.equal(r.status, 404);
});
