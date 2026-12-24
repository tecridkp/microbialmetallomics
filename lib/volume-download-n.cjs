'use strict';
// Purchase-gated download for Microbial Metallomics volumes after Volume 1 (Volume 1 keeps lib/volume-download.cjs).
// GET /volume-N/download?session_id=cs_...          -> verifies the Stripe Checkout Session, shows a download page
// GET /volume-N/download?session_id=cs_...&file=1   -> re-verifies, then streams the PDF from a PRIVATE Vercel Blob
// Env: STRIPE_SECRET_KEY (required), BLOB_READ_WRITE_TOKEN (required, private store).
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} | Microbial Metallomics</title>
<link rel="stylesheet" href="/assets/styles.css"></head>
<body><main style="max-width:40rem;margin:4rem auto;padding:0 1.25rem;font-family:Georgia,serif;line-height:1.6">
<p><a href="/">Microbial Metallomics</a></p>${body}</main></body></html>`;
}
async function verifySession(sessionId, plink, env, fetchImpl) {
  if (!sessionId || !/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return { ok: false, reason: 'invalid' };
  const res = await fetchImpl(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
  });
  if (!res.ok) return { ok: false, reason: `stripe_${res.status}` };
  const s = await res.json();
  const complete = s.status === 'complete';
  const paid = s.payment_status === 'paid' || s.payment_status === 'no_payment_required';
  if (!(complete && paid && s.payment_link === plink)) return { ok: false, reason: 'not_paid' };
  return { ok: true };
}
function createVolumeHandler(cfg, { env = process.env, fetchImpl = globalThis.fetch, blobGet } = {}) {
  const { vol, buyUrl, plink, blobPath, filename, title } = cfg;
  const getBlob = blobGet || ((p, o) => require('@vercel/blob').get(p, o));
  return async function handler(req, res) {
    const url = new URL(req.url, 'https://microbialmetallomics.com');
    const sessionId = url.searchParams.get('session_id') || '';
    const wantFile = url.searchParams.get('file') === '1';
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    const notFound = () => {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(page('Purchase not found', `<h1>Purchase not found</h1>
<p>We could not find a completed purchase for this link. If you just checked out, use the link from your Stripe receipt page, or contact us.</p>
<p><a href="${esc(buyUrl)}"><strong>Buy ${esc(title)}</strong></a></p>`));
    };
    if (!env.STRIPE_SECRET_KEY) { console.error('volume-download-n: STRIPE_SECRET_KEY missing'); return notFound(); }
    let v;
    try { v = await verifySession(sessionId, plink, env, fetchImpl); }
    catch (e) { console.error('volume-download-n: verify error', e && e.message); return notFound(); }
    if (!v.ok) return notFound();
    if (!wantFile) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const fileHref = `/volume-${vol}/download?session_id=${encodeURIComponent(sessionId)}&file=1`;
      return res.end(page('Your download', `<h1>Thank you</h1>
<p>Your copy of <em>${esc(title)}</em> is ready.</p>
<p><a href="${esc(fileHref)}"><strong>Download the PDF</strong></a></p>
<p>Bookmark this page to download again later.</p>`));
    }
    const blob = await getBlob(blobPath, { access: 'private' });
    if (!blob || !blob.stream) { console.error('volume-download-n: blob missing'); res.statusCode = 503; return res.end('File temporarily unavailable. Please retry shortly.'); }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    if (blob.blob && blob.blob.size) res.setHeader('Content-Length', String(blob.blob.size));
    const { Readable } = require('node:stream');
    Readable.fromWeb(blob.stream).pipe(res);
  };
}
module.exports = { createVolumeHandler, verifySession };
