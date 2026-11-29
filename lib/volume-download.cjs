'use strict';
// Purchase-gated download for "Microbial Metallomics, Volume 1".
// GET /volume-1/download?session_id=cs_...          -> verifies the Stripe Checkout Session, shows a download page
// GET /volume-1/download?session_id=cs_...&file=1   -> re-verifies, then streams the PDF from a PRIVATE Vercel Blob
// Env: STRIPE_SECRET_KEY (required), BLOB_READ_WRITE_TOKEN (required, private store),
//      MM_VOL1_BLOB_PATH (default "volume-1/mm-volume-1.pdf"), MM_VOL1_PAYMENT_LINK (default plink below).
const BUY_URL = 'https://buy.stripe.com/bJe8wQ7v9ck3bmo2Ld3ZK01';
const DEFAULT_PLINK = 'plink_1UhBoFIFZvqbznGsa1o5de1A';
const DEFAULT_BLOB = 'volume-1/mm-volume-1.pdf';
const FILENAME = 'Microbial-Metallomics-Volume-1.pdf';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} | Microbial Metallomics</title>
<link rel="stylesheet" href="/assets/styles.css"></head>
<body><main style="max-width:40rem;margin:4rem auto;padding:0 1.25rem;font-family:Georgia,serif;line-height:1.6">
<p><a href="/">Microbial Metallomics</a></p>${body}</main></body></html>`;
}

async function verifySession(sessionId, env, fetchImpl) {
  if (!sessionId || !/^cs_(live|test)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return { ok: false, reason: 'invalid' };
  const res = await fetchImpl(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
  });
  if (!res.ok) return { ok: false, reason: `stripe_${res.status}` };
  const s = await res.json();
  const plink = env.MM_VOL1_PAYMENT_LINK || DEFAULT_PLINK;
  const complete = s.status === 'complete';
  // amount_total 0 with a 100%-off code yields payment_status "no_payment_required"
  const paid = s.payment_status === 'paid' || s.payment_status === 'no_payment_required';
  const rightProduct = s.payment_link === plink;
  if (!(complete && paid && rightProduct)) return { ok: false, reason: 'not_paid' };
  return { ok: true, email: s.customer_details && s.customer_details.email };
}

function createHandler({ env = process.env, fetchImpl = globalThis.fetch, blobGet } = {}) {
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
<p><a href="${BUY_URL}"><strong>Buy Microbial Metallomics, Volume 1</strong></a></p>`));
    };

    if (!env.STRIPE_SECRET_KEY) { console.error('volume-download: STRIPE_SECRET_KEY missing'); return notFound(); }
    let v;
    try { v = await verifySession(sessionId, env, fetchImpl); }
    catch (e) { console.error('volume-download: verify error', e && e.message); return notFound(); }
    if (!v.ok) return notFound();

    if (!wantFile) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const fileHref = `/volume-1/download?session_id=${encodeURIComponent(sessionId)}&file=1`;
      return res.end(page('Your download', `<h1>Thank you</h1>
<p>Your copy of <em>Microbial Metallomics: Volume 1</em> is ready.</p>
<p><a href="${esc(fileHref)}"><strong>Download the PDF</strong></a></p>
<p>Bookmark this page to download again later.</p>`));
    }

    const blob = await getBlob(env.MM_VOL1_BLOB_PATH || DEFAULT_BLOB, { access: 'private' });
    if (!blob || !blob.stream) { console.error('volume-download: blob missing'); res.statusCode = 503; return res.end('File temporarily unavailable. Please retry shortly.'); }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${FILENAME}"`);
    if (blob.blob && blob.blob.size) res.setHeader('Content-Length', String(blob.blob.size));
    const { Readable } = require('node:stream');
    Readable.fromWeb(blob.stream).pipe(res);
  };
}

module.exports = { createHandler, verifySession, BUY_URL };
