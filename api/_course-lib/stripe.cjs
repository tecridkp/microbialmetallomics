'use strict';
// Tier 1 Stripe Checkout. Prices are computed on the server. Live charges require
// COURSES_LIVE_PAYMENTS=1; the flag is off unless that exact value is set.
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const { priceFor } = require('./catalog.cjs');

const COMPANION_ADDON_USD = 140;
const ORIGIN = 'https://microbialmetallomics.com';

function livePaymentsEnabled(env) {
  return String(env.COURSES_LIVE_PAYMENTS || '') === '1';
}

function checkoutMode(env) {
  const mode = String(env.COURSES_CHECKOUT_MODE || 'mock').toLowerCase();
  if (mode === 'stripe_test' || mode === 'stripe_live') return mode;
  return 'mock';
}

function truthyFlag(value) {
  return value === true || value === 'true' || value === 'on' || value === '1';
}

function buildLineItems(catalog, tier, { companionTextbook = false } = {}, nowMs) {
  const price = priceFor(tier, nowMs);
  const items = [{ name: 'Tier ' + tier.tier + ': ' + tier.title + ' (ICS Certificate of Completion)', amountUsd: price.amountUsd }];
  const addonUsd = Number(catalog && catalog.pricing && catalog.pricing.companionTextbookAddOnUsd) || COMPANION_ADDON_USD;
  if (companionTextbook) items.push({ name: 'Companion digital Volume 1 textbook (optional add-on)', amountUsd: addonUsd });
  return { items, pricePhase: price.pricePhase, totalUsd: items.reduce((s, i) => s + i.amountUsd, 0) };
}

function stripeKeyForMode(mode, env) {
  const key = String(env.STRIPE_SECRET_KEY || '');
  if (mode === 'stripe_live') {
    if (!livePaymentsEnabled(env)) {
      const err = new Error('Live payments are disabled.');
      err.code = 'live_payments_disabled';
      throw err;
    }
    if (!key.startsWith('sk_live_')) {
      const err = new Error('Live checkout requires a live secret key.');
      err.code = 'stripe_key_refused';
      throw err;
    }
    return key;
  }
  if (mode === 'stripe_test') {
    if (!key.startsWith('sk_test_')) {
      const err = new Error('Stripe test mode requires a test secret key; live keys are refused.');
      err.code = 'stripe_key_refused';
      throw err;
    }
    return key;
  }
  const err = new Error('Stripe checkout is not active.');
  err.code = 'stripe_key_refused';
  throw err;
}

async function createCheckoutSession({ catalog, tier, options, env, nowMs, fetchImpl = globalThis.fetch, random = randomBytes }) {
  const companionTextbook = truthyFlag(options && options.companionTextbook);
  const lines = buildLineItems(catalog, tier, { companionTextbook }, nowMs);
  const mode = checkoutMode(env);
  if (mode === 'mock') {
    const id = 'cs_test_mock' + random(12).toString('hex');
    return { mode, id, url: '/courses/portal?checkout=mock&session_id=' + id, ...lines };
  }
  const key = stripeKeyForMode(mode, env);
  const email = String((options && options.email) || '');
  const name = String((options && options.name) || '');
  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', ORIGIN + '/api/courses/checkout-return?session_id={CHECKOUT_SESSION_ID}');
  params.set('cancel_url', ORIGIN + '/courses/' + tier.id);
  params.set('allow_promotion_codes', 'true');
  params.set('customer_email', email);
  params.set('metadata[tier]', tier.id);
  params.set('metadata[credentialMode]', 'ics_completion');
  params.set('metadata[companionTextbook]', companionTextbook ? '1' : '0');
  params.set('metadata[certificateName]', name.slice(0, 120));
  params.set('metadata[pricePhase]', lines.pricePhase);
  params.set('metadata[totalUsd]', String(lines.totalUsd));
  lines.items.forEach((item, i) => {
    params.set('line_items[' + i + '][quantity]', '1');
    params.set('line_items[' + i + '][price_data][currency]', 'usd');
    params.set('line_items[' + i + '][price_data][unit_amount]', String(Math.round(item.amountUsd * 100)));
    params.set('line_items[' + i + '][price_data][product_data][name]', item.name);
  });
  const res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  if (!res.ok) { const err = new Error('Stripe checkout session failed'); err.code = 'stripe_' + res.status; throw err; }
  const s = await res.json();
  return { mode, id: s.id, url: s.url, ...lines };
}

async function retrieveCheckoutSession(sessionId, env, fetchImpl = globalThis.fetch) {
  const mode = checkoutMode(env);
  if (mode !== 'stripe_test' && mode !== 'stripe_live') return null;
  const key = stripeKeyForMode(mode, env);
  const res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(sessionId), {
    headers: { Authorization: 'Bearer ' + key },
  });
  if (!res.ok) return null;
  return res.json();
}

function sessionIsPaid(session) {
  if (!session || typeof session !== 'object') return false;
  const paid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
  return session.status === 'complete' && paid;
}

// Verify a Stripe webhook signature header (t=...,v1=...) without the Stripe SDK.
function verifyWebhookSignature(payload, header, secret, nowMs, toleranceS = 300) {
  if (!secret || typeof header !== 'string' || typeof payload !== 'string') return false;
  const parts = Object.fromEntries(header.split(',').map(p => p.trim().split('=', 2)));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > toleranceS) return false;
  const expected = createHmac('sha256', secret).update(t + '.' + payload).digest('hex');
  const signatures = header.split(',').map(p => p.trim()).filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  return signatures.some(got => got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected)));
}

module.exports = {
  COMPANION_ADDON_USD,
  livePaymentsEnabled,
  checkoutMode,
  truthyFlag,
  buildLineItems,
  createCheckoutSession,
  retrieveCheckoutSession,
  sessionIsPaid,
  verifyWebhookSignature,
};
