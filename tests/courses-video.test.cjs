'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createHandler } = require('../api/courses.js');
const { createMemoryStore, paths } = require('../api/_course-lib/store.cjs');
const auth = require('../api/_course-lib/auth.cjs');
const video = require('../api/_course-lib/video.cjs');

const ROOT = path.join(__dirname, '..');
const SECRET = 'video-test-secret-'.padEnd(48, 'x');
const PUBLIC_HASHES = {
  'assets/courses-video/module-1-1-manim-part-1.mp4': 'c018145c5eef2e1b6b9a49d64ed68361a40b31a6dfd867e84350c3b95c1b5989',
  'assets/courses-video/module-1-1-manim-part-2.mp4': '389f6a6e79c071b201f49966c16f0273c0870197f06fb680c81a64b37d72aed5',
  'assets/courses-video/module-1-1-manim-part-1.en.vtt': '46366dc22786aeb88010b56d041efa8faa4e4062f666c02000860e21ea71c26e',
  'assets/courses-video/module-1-1-manim-part-2.en.vtt': '6700b9ac185475fdbcb5aef06ca3a473ecead18d3e1a9928779a98c129937d85'
};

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
  const content = Buffer.alloc(video.CHUNK + 1234, 9);
  store.getVideo = async pathname => {
    reads.push(pathname);
    return missing ? null : content;
  };
  const env = { COURSES_SESSION_SECRET: SECRET, ...envOverrides };
  const handler = createHandler({ env, store, fetchImpl: async () => { throw new Error('network disabled'); } });
  function call(query, { cookie, headers = {}, method = 'GET', direct = false } = {}) {
    const url = direct ? '/api/courses/video?' + query : '/api/courses?action=video&' + query;
    return new Promise(resolve => {
      const req = { method, url, headers: { ...(cookie ? { cookie } : {}), ...headers } };
      const chunks = [];
      const res = {
        statusCode: 200, headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        write(b) { chunks.push(Buffer.from(b)); },
        end(b) {
          if (b) chunks.push(Buffer.isBuffer(b) ? b : Buffer.from(b));
          resolve({ status: this.statusCode, headers: this.headers, body: Buffer.concat(chunks) });
        }
      };
      handler(req, res);
    });
  }
  return { call, cookies, reads, content };
}

test('unauthenticated paid video requests return 401 for modules 1.2 through 1.5', async () => {
  const ctx = setup();
  for (const id of ['1.2', '1.3', '1.4', '1.5']) {
    for (const suffix of ['', '&file=video', '&file=captions', '&file=poster', '&check=1']) {
      for (const direct of [false, true]) {
        const r = await ctx.call('module=' + id + suffix, { direct, headers: { range: 'bytes=0-10' } });
        assert.equal(r.status, 401, id + suffix);
        assert.equal(r.headers['cache-control'], 'private, no-store');
        assert.equal(r.body.includes('blob.vercel-storage.com'), false);
      }
    }
    const forged = await ctx.call('module=' + id, { cookie: auth.COOKIE + '=forged' });
    assert.equal(forged.status, 401);
    const head = await ctx.call('module=' + id, { method: 'HEAD' });
    assert.equal(head.status, 401);
  }
  assert.equal(ctx.reads.length, 0);
  const unconfigured = setup({ COURSES_SESSION_SECRET: '' });
  assert.equal((await unconfigured.call('module=1.2')).status, 401);
});

test('paid video denies learners from another tier and revoked learners', async () => {
  const ctx = setup();
  for (const id of ['1.2', '1.3', '1.4', '1.5']) {
    for (const who of ['other', 'revoked']) {
      assert.equal((await ctx.call('module=' + id, { cookie: ctx.cookies[who] })).status, 403);
    }
  }
  assert.equal(ctx.reads.length, 0);
});

test('enrolled learners can stream private video ranges, captions, and posters', async () => {
  const ctx = setup();
  for (const id of ['1.2', '1.3', '1.4', '1.5']) {
    const first = await ctx.call('module=' + id, { cookie: ctx.cookies.enrolled, headers: { range: 'bytes=0-1' } });
    assert.equal(first.status, 206);
    assert.equal(first.headers['content-type'], 'video/mp4');
    assert.equal(first.headers['cache-control'], 'private, no-store');
    assert.equal(first.headers['accept-ranges'], 'bytes');
    assert.equal(first.body.length, 2);
    assert.equal(first.headers['content-range'], 'bytes 0-1/' + ctx.content.length);
    const chunk = await ctx.call('module=' + id + '&file=video', { cookie: ctx.cookies.enrolled, headers: { range: 'bytes=0-2097151' } });
    assert.equal(chunk.status, 206);
    assert.equal(chunk.body.length, video.CHUNK);
    const captions = await ctx.call('module=' + id + '&file=captions', { cookie: ctx.cookies.enrolled });
    assert.equal(captions.status, 200);
    assert.match(captions.headers['content-type'], /^text\/vtt/);
    const poster = await ctx.call('module=' + id + '&file=poster', { cookie: ctx.cookies.enrolled });
    assert.equal(poster.status, 200);
    assert.equal(poster.headers['content-type'], 'image/jpeg');
    assert.equal(ctx.reads.includes(video.PAID.get(id).video), true);
    assert.equal(JSON.stringify(first.headers).includes('blob.vercel-storage.com'), false);
  }
  const suffix = await ctx.call('module=1.2', { cookie: ctx.cookies.enrolled, headers: { range: 'bytes=-10' } });
  assert.equal(suffix.body.length, 10);
  const bad = await ctx.call('module=1.2', { cookie: ctx.cookies.enrolled, headers: { range: 'bytes=999999999-' } });
  assert.equal(bad.status, 416);
});

test('paid video rejects unknown modules, files, and traversal attempts', async () => {
  const ctx = setup();
  for (const q of ['', 'module=1.1', 'module=1.6', 'module=../keys', 'module=2.2', 'module=1.2&module=1.3', 'module=__proto__', 'module=1.2&file=../secret', 'module=1.2&file=video&file=poster', 'file=video']) {
    assert.equal((await ctx.call(q, { cookie: ctx.cookies.enrolled })).status, 400, q);
  }
  assert.equal(ctx.reads.length, 0);
});

test('missing private video returns 503 without a public fallback', async () => {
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
  const result = await video.getPrivateVideo(video.PAID.get('1.2').video, {}, blob);
  assert.equal(result.toString(), 'abc');
  assert.equal(seen.options.access, 'private');
  assert.equal(seen.pathname, 'courses/video/foundations/module-1-2.mp4');
});

test('paid video allowlist uses the exact private pathnames', () => {
  assert.deepEqual([...video.PAID.keys()], ['1.2', '1.3', '1.4', '1.5']);
  for (const id of ['1.2', '1.3', '1.4', '1.5']) {
    const slug = 'module-' + id.replace('.', '-');
    assert.equal(video.PAID.get(id).video, 'courses/video/foundations/' + slug + '.mp4');
    assert.equal(video.PAID.get(id).captions, 'courses/video/foundations/' + slug + '.en.vtt');
    assert.equal(video.PAID.get(id).poster, 'courses/video/foundations/' + slug + '-poster.jpg');
  }
});

test('public Module 1.1 videos stay byte-identical and paid media is not committed', () => {
  for (const [rel, hash] of Object.entries(PUBLIC_HASHES)) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), hash, rel);
  }
  const found = [];
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['.git', 'node_modules'].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/module-1-[2-5].*\.(mp4|vtt|jpg)$/i.test(e.name) || /courses\/video\/foundations/i.test(p)) found.push(path.relative(ROOT, p));
    }
  }
  walk(ROOT);
  assert.deepEqual(found, []);
  const lesson = fs.readFileSync(path.join(ROOT, 'courses/foundations/lesson-1.html'), 'utf8');
  assert.match(lesson, /module-1-1-manim-part-1\.mp4\?v=/);
  assert.match(lesson, /module-1-1-manim-part-2\.mp4\?v=/);
  assert.match(lesson, /3:14/);
  assert.match(lesson, /3:19/);
  assert.doesNotMatch(lesson, /autoplay/);
  const client = fs.readFileSync(path.join(ROOT, 'assets/courses.js'), 'utf8');
  assert.match(client, /\/api\/courses\/video\?module=/);
  assert.doesNotMatch(client, /blob\.vercel-storage\.com/);
  assert.doesNotMatch(client, /courses\/video\/foundations/);
});
