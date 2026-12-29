'use strict';
// Secure delivery of the optional companion digital Volume 1 textbook.
// The PDF itself is never stored in this repository. Configure a private Blob path
// through environment variables and grant access only after a paid add-on checkout.

const DEFAULT_BLOB = 'volume-1/mm-volume-1.pdf';
const FILENAME = 'Microbial-Metallomics-Volume-1.pdf';

function companionBlobPath(env) {
  return String(env.COURSES_COMPANION_VOL1_BLOB_PATH || env.MM_VOL1_BLOB_PATH || DEFAULT_BLOB);
}

function blobToken(env) {
  return String(env.COURSES_BLOB_READ_WRITE_TOKEN || env.BLOB_READ_WRITE_TOKEN || '');
}

async function readCompanionPdf({ env, blobGet }) {
  const getBlob = blobGet || ((pathname, options) => require('@vercel/blob').get(pathname, options));
  const options = { access: 'private', useCache: false };
  const token = blobToken(env);
  if (token) options.token = token;
  const blob = await getBlob(companionBlobPath(env), options);
  if (!blob || !blob.stream) return null;
  const chunks = [];
  for await (const chunk of blob.stream) chunks.push(Buffer.from(chunk));
  const buf = Buffer.concat(chunks);
  return buf.length ? buf : null;
}

async function serveCompanionTextbook({ res, env, learner, blobGet, fail }) {
  if (!learner) return fail(401, 'Sign in to download the companion textbook.');
  if (learner.enrolled === false) return fail(403, 'This textbook is not part of your enrollment.');
  if (!learner.companionTextbook) return fail(403, 'The companion textbook is available after the optional add-on is purchased.');
  let buf;
  try { buf = await readCompanionPdf({ env, blobGet }); }
  catch (e) { console.error('courses: companion textbook read failed', e && e.name); buf = null; }
  if (!buf) return fail(503, 'The companion textbook is not available yet.');
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="' + FILENAME + '"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.end(buf);
}

module.exports = { DEFAULT_BLOB, FILENAME, companionBlobPath, readCompanionPdf, serveCompanionTextbook };
