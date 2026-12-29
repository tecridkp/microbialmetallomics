'use strict';
// Private Foundations explainer videos in the private Vercel Blob store microbial-metallomics-confirmations.
// Only modules 1.2 through 1.5 are stored here. Module 1.1 is the public free preview.
const audioLib = require('./audio.cjs');

const PAID = new Map(['1.2', '1.3', '1.4', '1.5'].map(id => {
  const slug = 'module-' + id.replace('.', '-');
  return [id, {
    video: 'courses/video/foundations/' + slug + '.mp4',
    captions: 'courses/video/foundations/' + slug + '.en.vtt',
    poster: 'courses/video/foundations/' + slug + '-poster.jpg'
  }];
}));
const FILES = {
  video: { key: 'video', type: 'video/mp4', filename: id => 'microbial-metallomics-module-' + id.replace('.', '-') + '.mp4' },
  captions: { key: 'captions', type: 'text/vtt; charset=utf-8', filename: id => 'microbial-metallomics-module-' + id.replace('.', '-') + '.en.vtt' },
  poster: { key: 'poster', type: 'image/jpeg', filename: id => 'microbial-metallomics-module-' + id.replace('.', '-') + '-poster.jpg' }
};
const CHUNK = audioLib.CHUNK;
const MAX_BUFFERED_RESPONSE = 4 * 1024 * 1024;

function allowlistedPath(moduleId, file) {
  const entry = PAID.get(moduleId);
  const spec = FILES[file];
  if (!entry || !spec) return null;
  return entry[spec.key];
}

async function getPrivateVideo(pathname, env, blob) {
  return audioLib.getPrivateAudio(pathname, env, blob);
}

function applyPrivateHeaders(res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Vary', 'Cookie, Origin');
  res.setHeader('Accept-Ranges', 'bytes');
}

async function serveVideo({ req, res, url, env, learner, db, send, fail }) {
  if (!learner) return fail(401, 'Sign in to watch course video.');
  if (learner.tier !== 'foundations' || learner.enrolled === false) return fail(403, 'This video is not part of your enrollment.');
  const modules = url.searchParams.getAll('module');
  const files = url.searchParams.getAll('file');
  const id = modules.length === 1 ? modules[0] : '';
  const file = files.length === 0 ? 'video' : (files.length === 1 ? files[0] : '');
  const pathname = allowlistedPath(id, file);
  if (!pathname) return fail(400, 'Unknown video module.');
  if (url.searchParams.get('check') === '1') return send(200, { ok: true, module: id, file: file });

  const buf = db.getVideo ? await db.getVideo(pathname) : (db.getAudio ? await db.getAudio(pathname) : await getPrivateVideo(pathname, env));
  if (!buf || !buf.length) return fail(503, 'This video is not available yet.');

  const spec = FILES[file];
  applyPrivateHeaders(res);
  res.setHeader('Content-Type', spec.type);
  res.setHeader('Content-Disposition', 'inline; filename="' + spec.filename(id) + '"');

  if (req.method === 'HEAD') {
    res.statusCode = 200;
    res.setHeader('Content-Length', String(buf.length));
    return res.end();
  }

  let body = buf;
  if (req.headers.range) {
    const range = audioLib.parseRange(req.headers.range, buf.length);
    if (!range) {
      res.setHeader('Content-Range', 'bytes */' + buf.length);
      res.statusCode = 416;
      return res.end();
    }
    body = buf.subarray(range.start, range.end + 1);
    res.statusCode = 206;
    res.setHeader('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + buf.length);
  } else if (buf.length > CHUNK && typeof res.write === 'function') {
    // Stream full responses in small writes so playback stays within function limits.
    res.statusCode = 200;
    res.setHeader('Content-Length', String(buf.length));
    for (let offset = 0; offset < buf.length; offset += 256 * 1024) res.write(buf.subarray(offset, offset + 256 * 1024));
    return res.end();
  } else if (buf.length > MAX_BUFFERED_RESPONSE) {
    body = buf.subarray(0, CHUNK);
    res.statusCode = 206;
    res.setHeader('Content-Range', 'bytes 0-' + (CHUNK - 1) + '/' + buf.length);
  } else {
    res.statusCode = 200;
  }
  res.setHeader('Content-Length', String(body.length));
  return res.end(body);
}

module.exports = { PAID, FILES, CHUNK, allowlistedPath, getPrivateVideo, serveVideo };
