'use strict';
// Tier 1 checkout scaffold. Strictly test/mock-safe: live Stripe keys are refused and the
// default mode never contacts Stripe. Live checkout stays disabled until launch approval.
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const { priceFor } = require('./catalog.cjs');

const COMPANION_ADDON_USD = 140;

function checkoutMode(env) {
  const mode = String(env.COURSES_CHECKOUT_MODE || 'mock').toLowerCase();
  return mode === 'stripe_test' ? 'stripe_test' : 'mock';
}

function buildLineItems(catalog, tier, { companionTextbook = false } = {}, nowMs) {
  const price = priceFor(tier, nowMs);
  const items = [{ name: 'Tier ' + tier.tier + ': ' + tier.title + ' (ICS Certificate of Completion)', amountUsd: price.amountUsd }];
  const addonUsd = Number(catalog && catalog.pricing && catalog.pricing.companionTextbookAddOnUsd) || COMPANION_ADDON_USD;
  if (companionTextbook) items.push({ name: 'Companion digital Volume 1 textbook (optional add-on)', amountUsd: addonUsd });
  return { items, pricePhase: price.pricePhase, totalUsd: items.reduce((s, i) => s + i.amountUsd, 0) };
}

async function createCheckoutSession({ catalog, tier, options, env, nowMs, fetchImpl = globalThis.fetch, random = randomBytes }) {
  const lines = buildLineItems(catalog, tier, options, nowMs);
  const mode = checkoutMode(env);
  if (mode === 'mock') {
    const id = 'cs_test_mock' + random(12).toString('hex');
    return { mode, id, url: '/courses/portal?checkout=mock&session_id=' + id, ...lines };
  }
  const key = String(env.STRIPE_SECRET_KEY || '');
  if (!key.startsWith('sk_test_')) {
    const err = new Error('Stripe test mode requires a test secret key; live keys are refused in this scaffold.');
    err.code = 'stripe_key_refused';
    throw err;
  }
  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', 'https://microbialmetallomics.com/courses/portal?session_id={CHECKOUT_SESSION_ID}');
  params.set('cancel_url', 'https://microbialmetallomics.com/courses/' + tier.id);
  params.set('allow_promotion_codes', 'true');
  params.set('metadata[tier]', tier.id);
  params.set('metadata[credentialMode]', 'ics_completion');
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

// Verify a Stripe webhook signature header (t=...,v1=...) without the Stripe SDK.
function verifyWebhookSignature(payload, header, secret, nowMs, toleranceS = 300) {
  if (!secret || typeof header !== 'string') return false;
  const parts = Object.fromEntries(header.split(',').map(p => p.trim().split('=', 2)));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(nowMs / 1000 - t) > toleranceS) return false;
  const expected = createHmac('sha256', secret).update(t + '.' + payload).digest('hex');
  const got = String(parts.v1 || '');
  return got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

module.exports = { COMPANION_ADDON_USD, checkoutMode, buildLineItems, createCheckoutSession, verifyWebhookSignature };
