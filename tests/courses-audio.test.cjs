'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHandler } = require('../api/courses.js');
const { createMemoryStore, paths } = require('../api/_course-lib/store.cjs');
const auth = require('../api/_course-lib/auth.cjs');
const audio = require('../api/_course-lib/audio.cjs');

const ROOT = path.join(__dirname, '..');
const SECRET = 'audio-test-secret-'.padEnd(48, 'x');

function setup(envOverrides = {}, missing = false) {
  const learners = {
    enrolled: { learnerId: 'lrn_' + 'a'.repeat(24), tier: 'foundations', enrolled: true },
    other: { learnerId: 'lrn_' + 'b'.repeat(24), tier: 'research-seminar', enrolled: true },
    revoked: { learnerId: 'lrn_' + 'c'.repeat(24), tier: 'foundations', enrolled: false }
  };
  const seed = {};
  const cookies = {};
  for (const [name, l] of Object.entries(learners)) {
    seed[paths.learner(l.learnerId)] = l;
    cookies[name] = auth.COOKIE + '=' + encodeURIComponent(auth.issueSession(SECRET, l.learnerId, Date.now()));
  }
  const store = createMemoryStore(seed);
  const reads = [];
  const content = Buffer.alloc(audio.CHUNK + 1234, 7);
  store.getAudio = async pathname => {
    reads.push(pathname);
    return missing ? null : content;
  };
  const env = { COURSES_SESSION_SECRET: SECRET, ...envOverrides };
  const handler = createHandler({ env, store, fetchImpl: async () => { throw new Error('network disabled'); } });
  function call(query, { cookie, headers = {}, method = 'POST', direct = false } = {}) {
    const url = direct ? '/api/courses/audio?' + query : '/api/courses?action=audio&' + query;
    return new Promise(resolve => {
      const req = { method: method === 'POST' ? 'GET' : method, url, headers: { ...(cookie ? { cookie } : {}), ...headers } };
      const res = {
        statusCode: 200, headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        end(b) { resolve({ status: this.statusCode, headers: this.headers, body: Buffer.isBuffer(b) ? b : Buffer.from(b || '') }); }
      };
      handler(req, res);
    });
  }
  return { call, cookies, reads, content, handler };
}

test('unauthenticated paid audio requests return 401 for modules 1.2 through 1.5', async () => {
  const ctx = setup();
  for (const id of ['1.2', '1.3', '1.4', '1.5']) {
    for (const suffix of ['', '&download=1', '&check=1']) {
      for (const direct of [false, true]) {
        const r = await ctx.call('module=' + id + suffix, { direct, headers: { range: 'bytes=0-10' } });
        assert.equal(r.status, 401, id + suffix);
        assert.equal(r.headers['cache-control'], 'private, no-store');
      }
    }
    const forged = await ctx.call('module=' + id, { cookie: auth.COOKIE + '=forged' });
    assert.equal(forged.status, 401);
  }
  assert.equal(ctx.reads.length, 0);
  const unconfigured = setup({ COURSES_SESSION_SECRET: '' });
  assert.equal((await unconfigured.call('module=1.2')).status, 401);
});

test('audio denies learners from another tier and revoked learners', async () => {
  const ctx = setup();
  for (const id of ['1.2', '1.3', '1.4', '1.5']) {
    for (const who of ['other', 'revoked']) {
      assert.equal((await ctx.call('module=' + id, { cookie: ctx.cookies[who] })).status, 403);
    }
  }
  assert.equal(ctx.reads.length, 0);
});

test('enrolled learners can stream ranges and download private audio', async () => {
  const ctx = setup();
  for (const id of ['1.2', '1.3', '1.4', '1.5']) {
    const first = await ctx.call('module=' + id, { cookie: ctx.cookies.enrolled, headers: { range: 'bytes=0-2097151' } });
    assert.equal(first.status, 206);
    assert.equal(first.headers['content-type'], 'audio/mpeg');
    assert.equal(first.headers['cache-control'], 'private, no-store');
    assert.equal(first.body.length, audio.CHUNK);
    assert.equal(first.headers['content-range'], 'bytes 0-' + (audio.CHUNK - 1) + '/' + ctx.content.length);
    const last = await ctx.call('module=' + id + '&download=1', { cookie: ctx.cookies.enrolled, headers: { range: 'bytes=' + audio.CHUNK + '-' } });
    assert.equal(last.status, 206);
    assert.equal(last.body.length, 1234);
    assert.match(last.headers['content-disposition'], /^attachment;/);
    assert.equal(ctx.reads[ctx.reads.length - 1], audio.PAID.get(id));
  }
  const suffix = await ctx.call('module=1.2', { cookie: ctx.cookies.enrolled, headers: { range: 'bytes=-10' } });
  assert.equal(suffix.body.length, 10);
  const bad = await ctx.call('module=1.2', { cookie: ctx.cookies.enrolled, headers: { range: 'bytes=999999999-' } });
  assert.equal(bad.status, 416);
});

test('audio rejects unknown modules and traversal attempts', async () => {
  const ctx = setup();
  for (const q of ['', 'module=1.6', 'module=../keys', 'module=2.2', 'module=1.2&module=1.3', 'module=__proto__']) {
    assert.equal((await ctx.call(q, { cookie: ctx.cookies.enrolled })).status, 400, q);
  }
  assert.equal(ctx.reads.length, 0);
});

test('free lesson download authorization requires enrollment', async () => {
  const ctx = setup();
  assert.equal((await ctx.call('module=1.1&download=1')).status, 401);
  const r = await ctx.call('module=1.1&download=1', { cookie: ctx.cookies.enrolled });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).url, '/assets/courses-audio/module-1-1.mp3');
});

test('missing private audio returns 503 without a public fallback', async () => {
  const ctx = setup({}, true);
  const r = await ctx.call('module=1.2', { cookie: ctx.cookies.enrolled });
  assert.equal(r.status, 503);
});

test('private Blob reader requests private access and never exposes storage URLs', async () => {
  let seen;
  const blob = {
    async get(pathname, options) {
      seen = { pathname, options };
      return { stream: (async function* () { yield Buffer.from('abc'); })() };
    }
  };
  const result = await audio.getPrivateAudio(audio.PAID.get('1.2'), {}, blob);
  assert.equal(result.toString(), 'abc');
  assert.equal(seen.options.access, 'private');
});

test('only the free lesson recording is present in public site assets', () => {
  const found = [];
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['.git', 'node_modules', '.git'].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/module-1-[1-5].*\.mp3$|sample-module-1-1.*\.mp3$/i.test(e.name)) found.push(path.relative(ROOT, p));
    }
  }
  walk(ROOT);
  assert.deepEqual(found, ['assets/courses-audio/module-1-1.mp3']);
  const lesson = fs.readFileSync(path.join(ROOT, 'courses/foundations/lesson-1.html'), 'utf8');
  assert.match(lesson, /data-lesson-audio="1.1"/);
});
