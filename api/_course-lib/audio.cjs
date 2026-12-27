'use strict';
// Private narration in the private Vercel Blob store microbial-metallomics-confirmations.
// Only modules 1.2 through 1.5 are stored here. Module 1.1 is the public free preview.
const PAID = new Map(['1.2', '1.3', '1.4', '1.5'].map(id => [id, 'courses/audio/foundations/module-' + id.replace('.', '-') + '.mp3']));
const CHUNK = 2 * 1024 * 1024;

async function getPrivateAudio(pathname, env, blob) {
  const sdk = blob || require('@vercel/blob');
  const options = { access: 'private', useCache: false };
  if (env.COURSES_AUDIO_BLOB_READ_WRITE_TOKEN) options.token = env.COURSES_AUDIO_BLOB_READ_WRITE_TOKEN;
  try {
    const result = await sdk.get(pathname, options);
    if (!result || !result.stream) return null;
    const chunks = [];
    for await (const chunk of result.stream) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  } catch (error) {
    if ((sdk.BlobNotFoundError && error instanceof sdk.BlobNotFoundError) || (error && error.name === 'BlobNotFoundError')) return null;
    throw error;
  }
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start, end;
  if (!m[1]) {
    const suffix = Number(m[2]);
    if (!suffix) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Number(m[2]) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return null;
  return { start, end: Math.min(end, size - 1, start + CHUNK - 1) };
}

async function serveAudio({ req, res, url, env, learner, db, send, fail }) {
  if (!learner) return fail(401, 'Sign in to listen to course audio.');
  if (learner.tier !== 'foundations' || learner.enrolled === false) return fail(403, 'This audio is not part of your enrollment.');
  const values = url.searchParams.getAll('module');
  const id = values.length === 1 ? values[0] : '';
  const download = url.searchParams.get('download') === '1';
  if (id === '1.1') {
    // The free recording is public; downloading it through the player is reserved for enrolled learners.
    if (download || url.searchParams.get('check') === '1') {
      return send(200, { ok: true, module: id, url: '/assets/courses-audio/module-1-1.mp3' });
    }
    return fail(400, 'Unknown audio module.');
  }
  if (!PAID.has(id)) return fail(400, 'Unknown audio module.');
  if (url.searchParams.get('check') === '1') return send(200, { ok: true, module: id });

  // Preview deployments read the Phase 2 copies stored under preview/, so production audio stays unchanged.
  const pathname = env.VERCEL_ENV === 'preview'
    ? PAID.get(id).replace('courses/audio/foundations/', 'courses/audio/foundations/preview/')
    : PAID.get(id);
  const buf = db.getAudio ? await db.getAudio(pathname) : await getPrivateAudio(pathname, env);
  if (!buf || !buf.length) return fail(503, 'This audio is not available yet.');

  const filename = 'microbial-metallomics-module-' + id.replace('.', '-') + '.mp3';
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Vary', 'Cookie, Origin');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', (download ? 'attachment' : 'inline') + '; filename="' + filename + '"');

  let body = buf;
  if (req.headers.range) {
    const range = parseRange(req.headers.range, buf.length);
    if (!range) {
      res.setHeader('Content-Range', 'bytes */' + buf.length);
      res.statusCode = 416;
      return res.end();
    }
    body = buf.subarray(range.start, range.end + 1);
    res.statusCode = 206;
    res.setHeader('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + buf.length);
  } else if (buf.length > CHUNK && typeof res.write === 'function') {
    // Stream full responses. The lesson player requests bounded ranges instead.
    res.statusCode = 200;
    res.setHeader('Content-Length', String(buf.length));
    for (let offset = 0; offset < buf.length; offset += 256 * 1024) res.write(buf.subarray(offset, offset + 256 * 1024));
    return res.end();
  } else if (buf.length > CHUNK) {
    body = buf.subarray(0, CHUNK);
    res.statusCode = 206;
    res.setHeader('Content-Range', 'bytes 0-' + (CHUNK - 1) + '/' + buf.length);
  } else {
    res.statusCode = 200;
  }
  res.setHeader('Content-Length', String(body.length));
  return res.end(body);
}

module.exports = { PAID, CHUNK, getPrivateAudio, parseRange, serveAudio };
