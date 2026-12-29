'use strict';
// Consolidated course API router. Reached as /api/courses/<action> through the vercel.json rewrite
// /api/courses/:action -> /api/courses?action=:action. Live Stripe charges stay behind COURSES_LIVE_PAYMENTS.
const { randomBytes } = require('node:crypto');
const catalogLib = require('./_course-lib/catalog.cjs');
const storeLib = require('./_course-lib/store.cjs');
const auth = require('./_course-lib/auth.cjs');
const stripeLib = require('./_course-lib/stripe.cjs');
const assessment = require('./_course-lib/assessment.cjs');
const evaluation = require('./_course-lib/evaluation.cjs');
const certificate = require('./_course-lib/certificate.cjs');
const pdf = require('./_course-lib/pdf.cjs');
const audioLib = require('./_course-lib/audio.cjs');
const textbookLib = require('./_course-lib/textbook.cjs');

const ORIGIN = 'https://microbialmetallomics.com';
const EMAIL_RE = /^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const GET_ACTIONS = new Set(['catalog', 'config', 'assessment', 'progress', 'verify', 'recover-confirm', 'certificate-file', 'certificate-pdf', 'checkout-return', 'module', 'workbook', 'study', 'audio', 'companion-textbook']);
const POST_ACTIONS = new Set(['checkout', 'review-enroll', 'webhook', 'waitlist', 'application', 'recover', 'lesson-complete', 'assessment-submit', 'evaluation', 'certificate', 'mock-complete']);

function allowedOrigin(origin, env) {
  if (!origin) return true;
  if (origin === ORIGIN || origin === 'https://www.microbialmetallomics.com') return true;
  if (env.VERCEL_ENV === 'preview' && env.VERCEL_URL && origin === 'https://' + env.VERCEL_URL) return true;
  return env.VERCEL_ENV !== 'production' && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
}

function clean(value, max) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
}

async function readRawBody(req) {
  if (typeof req.rawBody === 'string') return req.rawBody;
  if (typeof req.body === 'string') { req.rawBody = req.body; return req.body; }
  if (Buffer.isBuffer(req.body)) { req.rawBody = req.body.toString('utf8'); return req.rawBody; }
  if (typeof req[Symbol.asyncIterator] === 'function' && (req.body === undefined || req.body === null)) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 65536) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(Buffer.from(c)); }
    req.rawBody = Buffer.concat(chunks).toString('utf8');
    return req.rawBody;
  }
  if (req.body !== undefined && req.body !== null && typeof req.body === 'object') {
    req.rawBody = JSON.stringify(req.body);
    return req.rawBody;
  }
  req.rawBody = '';
  return '';
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      req.rawBody = req.body;
      const ct = String(req.headers['content-type'] || '');
      if (ct.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(req.body));
      return req.body.trim() ? JSON.parse(req.body) : {};
    }
    if (Buffer.isBuffer(req.body)) {
      req.rawBody = req.body.toString('utf8');
      const ct = String(req.headers['content-type'] || '');
      if (!req.rawBody.trim()) return {};
      if (ct.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(req.rawBody));
      return JSON.parse(req.rawBody);
    }
    return req.body;
  }
  const raw = await readRawBody(req);
  const ct = String(req.headers['content-type'] || '');
  if (!raw.trim()) return {};
  if (ct.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  return JSON.parse(raw);
}

function createHandler({ env = process.env, store, now = () => Date.now(), random = randomBytes, fetchImpl = globalThis.fetch, catalogPath, blobGet } = {}) {
  const db = storeLib.withSeedFallback(store || storeLib.createBlobStore());
  const secret = () => String(env.COURSES_SESSION_SECRET || '');

  return async function handler(req, res) {
    const url = new URL(req.url, ORIGIN);
    let action = url.searchParams.get('action') || '';
    if (!action) {
      const m = url.pathname.match(/^\/api\/courses\/([a-z-]+)\/?$/);
      if (m) action = m[1];
    }
    const send = (status, body, extra = {}) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
      res.end(JSON.stringify(body));
    };
    const fail = (status, message, extra) => send(status, { ok: false, message, ...(extra || {}) });

    const origin = req.headers.origin;
    if (!allowedOrigin(origin, env)) return fail(403, 'Origin not allowed.');
    if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); res.setHeader('Access-Control-Allow-Credentials', 'true'); }
    if (req.method === 'OPTIONS') { res.statusCode = 204; res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); return res.end(); }

    let catalog;
    try { catalog = catalogLib.loadCatalog(catalogPath); }
    catch (e) { console.error('courses: catalog invalid', e.catalogErrors || e.message); return fail(503, 'Course catalog is unavailable.'); }

    if (!GET_ACTIONS.has(action) && !POST_ACTIONS.has(action)) return fail(404, 'Unknown course action.');
    const wantsPost = POST_ACTIONS.has(action);
    if (wantsPost && req.method !== 'POST') { res.setHeader('Allow', 'POST'); return fail(405, 'Use POST for this action.'); }
    if (!wantsPost && req.method !== 'GET') { res.setHeader('Allow', 'GET'); return fail(405, 'Use GET for this action.'); }

    let data = {};
    if (wantsPost) {
      try {
        if (action === 'webhook') {
          const raw = await readRawBody(req);
          data = raw.trim() ? JSON.parse(raw) : {};
        } else {
          data = await readBody(req);
        }
      } catch (e) { return fail(e.status || 400, 'The request body could not be read.'); }
      if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(400, 'The request body could not be read.');
      if (typeof data.action === 'string' && data.action !== action) return fail(400, 'Action mismatch.');
    }

    // Audio always rejects unauthenticated requests with 401, including when course services are unconfigured.
    if (action === 'audio') {
      let audioLearner = null;
      try {
        if (secret().length >= 32) audioLearner = auth.readSession(secret(), auth.validLearnerId, req.headers.cookie, now());
      } catch (e) { audioLearner = null; }
      if (!audioLearner) return fail(401, 'Sign in to listen to course audio.');
    }

    const needsSecret = !['catalog', 'config', 'verify'].includes(action);
    if (needsSecret && secret().length < 32) return fail(503, 'Course services are not configured.');

    const learnerId = () => auth.readSession(secret(), auth.validLearnerId, req.headers.cookie, now());
    const loadLearner = async () => { const id = learnerId(); return id ? [id, await db.getJson(storeLib.paths.learner(id))] : [null, null]; };
    const setSession = id => ({ 'Set-Cookie': auth.sessionCookie(auth.issueSession(secret(), id, now()), { secure: env.VERCEL_ENV !== 'development' }) });

    try {
      switch (action) {
        case 'catalog':
          return send(200, { ok: true, ...catalogLib.publicCatalog(catalog, now()) });

        case 'config':
          return send(200, { ok: true, previewEnrollment: env.VERCEL_ENV === 'preview' && env.COURSES_PREVIEW_REVIEW === '1' && stripeLib.checkoutMode(env) === 'mock', reviewAccess: String(env.COURSES_REVIEW_ACCESS_CODE || '').length >= 16, credentialMode: catalog.credentialMode, checkoutMode: stripeLib.checkoutMode(env), livePaymentsEnabled: stripeLib.livePaymentsEnabled(env), passThresholdPercent: assessment.PASS_THRESHOLD_PERCENT, evaluationRequiredBeforeCertificate: true, disclosure: catalogLib.disclosureText() });

        case 'checkout': {
          const tier = catalogLib.tierById(catalog, clean(data.tier, 60));
          if (!tier) return fail(400, 'Unknown course tier.');
          if (!tier.purchasable) return fail(409, 'Paid enrollment for this tier is not open. Please use the waitlist or application form.', { enrollment: tier.enrollment });
          const email = clean(data.email, 254).toLowerCase();
          const name = clean(data.name, 120);
          if (!EMAIL_RE.test(email)) return fail(400, 'Enter a valid email address.');
          if (name.length < 2) return fail(400, 'Enter the name to appear on the certificate.');
          const companionTextbook = stripeLib.truthyFlag(data.companionTextbook);
          let session;
          try {
            session = await stripeLib.createCheckoutSession({ catalog, tier, options: { companionTextbook, email, name }, env, nowMs: now(), fetchImpl, random });
          } catch (e) {
            if (e.code === 'live_payments_disabled') return fail(503, 'Live payments are not enabled.');
            if (e.code === 'stripe_key_refused') return fail(503, 'Checkout is not available.');
            throw e;
          }
          await db.putJson(storeLib.paths.checkout(session.id), { sessionId: session.id, tier: tier.id, email, name, mode: session.mode, totalUsd: session.totalUsd, pricePhase: session.pricePhase, companionTextbook, status: 'pending', createdAt: new Date(now()).toISOString() });
          return send(200, { ok: true, mode: session.mode, sessionId: session.id, checkoutUrl: session.url, totalUsd: session.totalUsd, pricePhase: session.pricePhase, disclosure: catalogLib.disclosureText(), message: session.mode === 'mock' ? 'Test enrollment started. No payment was taken.' : 'Checkout session created.' });
        }

        case 'review-enroll': {
          // Complimentary reviewer enrollment gated by a private access code (env COURSES_REVIEW_ACCESS_CODE).
          // Disabled unless the code is configured with at least 16 characters. No payment is taken.
          const reviewCode = String(env.COURSES_REVIEW_ACCESS_CODE || '');
          if (reviewCode.length < 16) return fail(404, 'Unknown course action.');
          const given = clean(data.accessCode, 200);
          const ha = require('node:crypto').createHash('sha256').update(given).digest();
          const hb = require('node:crypto').createHash('sha256').update(reviewCode).digest();
          if (!given || !require('node:crypto').timingSafeEqual(ha, hb)) return fail(403, 'That review access code is not valid.');
          const email = clean(data.email, 254).toLowerCase();
          const name = clean(data.name, 120);
          if (!EMAIL_RE.test(email)) return fail(400, 'Enter a valid email address.');
          if (name.length < 2) return fail(400, 'Enter the name to appear on the certificate.');
          const hash = auth.emailHash(secret(), email);
          const idx = await db.getJson(storeLib.paths.emailIndex(hash));
          let lid = idx && auth.validLearnerId(idx.learnerId) ? idx.learnerId : 'lrn_' + random(12).toString('hex');
          let learner = await db.getJson(storeLib.paths.learner(lid));
          if (!learner) learner = { learnerId: lid, email, name, tier: 'foundations', enrolled: true, enrolledAt: new Date(now()).toISOString(), completedModules: [], lessonsComplete: false, attempts: 0, credentialMode: 'ics_completion', reviewAccess: true };
          learner.enrolled = true;
          if (!learner.name) learner.name = name;
          await db.putJson(storeLib.paths.learner(lid), learner);
          await db.putJson(storeLib.paths.emailIndex(hash), { learnerId: lid });
          return send(200, { ok: true, message: 'Review access granted.' }, setSession(lid));
        }

        case 'mock-complete': {
          // Draft/test helper: completes a MOCK checkout. Disabled in production and for non-mock sessions.
          if (env.VERCEL_ENV === 'production' || stripeLib.checkoutMode(env) !== 'mock') return fail(404, 'Unknown course action.');
          const sid = clean(data.sessionId, 120);
          const result = await fulfillCheckout(sid, { requireMock: true });
          if (!result.ok) return fail(result.status, result.message);
          return send(200, { ok: true, message: 'Mock enrollment recorded.' }, setSession(result.learnerId));
        }

        case 'checkout-return': {
          // Lost-redirect safe return: a completed session opens the portal.
          // If the webhook has not arrived yet, a paid Stripe session is fulfilled here.
          const sid = clean(url.searchParams.get('session_id'), 120);
          let rec = sid ? await db.getJson(storeLib.paths.checkout(sid)) : null;
          if (rec && rec.status !== 'complete' && (rec.mode === 'stripe_test' || rec.mode === 'stripe_live')) {
            try {
              const session = await stripeLib.retrieveCheckoutSession(sid, env, fetchImpl);
              if (session && session.livemode && !stripeLib.livePaymentsEnabled(env)) {
                return fail(503, 'Live payments are not enabled.');
              }
              if (stripeLib.sessionIsPaid(session) && paidAmountMatches(rec, session)) {
                await fulfillCheckout(sid, { requireMock: false });
                rec = await db.getJson(storeLib.paths.checkout(sid));
              }
            } catch (e) {
              if (e.code === 'live_payments_disabled' || e.code === 'stripe_key_refused') return fail(503, 'Checkout is not available.');
              throw e;
            }
          }
          if (!rec || rec.status !== 'complete' || !rec.learnerId) return fail(404, 'No completed enrollment was found for this checkout. Request an access link by email from the portal.');
          res.statusCode = 303;
          res.setHeader('Location', '/courses/portal');
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('Set-Cookie', setSession(rec.learnerId)['Set-Cookie']);
          return res.end();
        }

        case 'webhook': {
          const raw = typeof req.rawBody === 'string' ? req.rawBody : '';
          const whSecret = String(env.COURSES_STRIPE_WEBHOOK_SECRET || env.STRIPE_WEBHOOK_SECRET || '');
          if (!stripeLib.verifyWebhookSignature(raw, req.headers['stripe-signature'], whSecret, now())) return fail(400, 'Invalid webhook signature.');
          const eventId = clean(data.id, 120);
          if (!/^evt_[A-Za-z0-9_]+$/.test(eventId)) return fail(400, 'Invalid event.');
          if (data.livemode === true && !stripeLib.livePaymentsEnabled(env)) return fail(503, 'Live payments are not enabled.');
          const fresh = await db.claim(storeLib.paths.webhookEvent(eventId), { receivedAt: new Date(now()).toISOString(), type: clean(data.type, 80) });
          if (!fresh) return send(200, { ok: true, duplicate: true });
          if (data.type === 'checkout.session.completed') {
            const obj = (data.data && data.data.object) || {};
            const paid = obj.payment_status === 'paid' || obj.payment_status === 'no_payment_required';
            if (paid && typeof obj.id === 'string') {
              const rec = await db.getJson(storeLib.paths.checkout(obj.id));
              if (rec && paidAmountMatches(rec, obj)) await fulfillCheckout(obj.id, { requireMock: false });
            }
          }
          return send(200, { ok: true, duplicate: false });
        }

        case 'waitlist':
        case 'application': {
          const tier = catalogLib.tierById(catalog, clean(data.tier, 60));
          if (!tier) return fail(400, 'Unknown course tier.');
          const expected = action === 'application' ? 'application' : 'waitlist';
          if (tier.purchasable || tier.enrollment !== expected) return fail(409, action === 'application' ? 'This tier does not use cohort applications.' : 'This tier does not use a waitlist.');
          if (data.company) return send(200, { ok: true, message: 'Thank you. Your request was received.' });
          const email = clean(data.email, 254).toLowerCase();
          const name = clean(data.name, 120);
          if (!EMAIL_RE.test(email)) return fail(400, 'Enter a valid email address.');
          if (name.length < 2) return fail(400, 'Enter your name.');
          if (!(data.consent === true || data.consent === 'true' || data.consent === 'on')) return fail(400, 'Please confirm that you agree to be contacted about this course tier.');
          const id = auth.emailHash(secret(), tier.id + ':' + email).slice(0, 32);
          const record = { intakeId: id, kind: action, tier: tier.id, name, email, role: clean(data.role, 160), background: clean(data.background, 2000), status: 'received', submittedAt: new Date(now()).toISOString(), draftOnly: true };
          await db.putJson(storeLib.paths.intake(tier.id, id), record);
          return send(200, { ok: true, intakeId: id, message: action === 'application' ? 'Thank you. Your cohort application was received.' : 'Thank you. You are on the waitlist for this tier.' });
        }

        case 'recover': {
          const email = clean(data.email, 254).toLowerCase();
          const generic = 'If this email address is enrolled, an access link is on its way.';
          if (!EMAIL_RE.test(email)) return fail(400, 'Enter a valid email address.');
          const idx = await db.getJson(storeLib.paths.emailIndex(auth.emailHash(secret(), email)));
          if (!idx || !auth.validLearnerId(idx.learnerId)) return send(200, { ok: true, message: generic });
          const token = auth.issueMagicLink(secret(), idx.learnerId, now(), random(12).toString('hex'));
          const link = ORIGIN + '/api/courses/recover-confirm?token=' + encodeURIComponent(token);
          // Draft scaffold: no email is sent. The link is delivered only through the injected draft outbox (tests, preview review).
          if (typeof env.__draftOutbox === 'function') env.__draftOutbox({ to: email, link });
          const body = { ok: true, message: generic };
          if (env.COURSES_EXPOSE_DRAFT_LINKS === '1' && env.VERCEL_ENV !== 'production') body.draftLink = link;
          return send(200, body);
        }

        case 'recover-confirm': {
          const v = auth.verifyToken(secret(), url.searchParams.get('token') || '', now());
          if (!v || v.t !== 'magic' || !auth.validLearnerId(v.lid)) return fail(400, 'This access link has expired or is not valid. Request a new link from the portal.');
          const learner = await db.getJson(storeLib.paths.learner(v.lid));
          if (!learner) return fail(400, 'This access link has expired or is not valid. Request a new link from the portal.');
          res.statusCode = 303;
          res.setHeader('Location', '/courses/portal');
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('Set-Cookie', setSession(v.lid)['Set-Cookie']);
          return res.end();
        }

        case 'progress': {
          const [, learner] = await loadLearner();
          if (!learner) return fail(401, 'Sign in to view your course progress.');
          return send(200, { ok: true, tier: learner.tier, companionTextbook: Boolean(learner.companionTextbook), progress: progressOf(learner), gate: evaluation.certificateGate(learner) });
        }

        case 'lesson-complete': {
          const [id, learner] = await loadLearner();
          if (!learner) return fail(401, 'Sign in to update your progress.');
          const tier = catalogLib.tierById(catalog, learner.tier);
          const moduleId = clean(data.moduleId, 10);
          if (!tier.modules.some(m => m.id === moduleId)) return fail(400, 'Unknown module.');
          learner.completedModules = Array.from(new Set([...(learner.completedModules || []), moduleId]));
          learner.lessonsComplete = tier.modules.every(m => learner.completedModules.includes(m.id));
          await db.putJson(storeLib.paths.learner(id), learner);
          return send(200, { ok: true, progress: progressOf(learner) });
        }

        case 'assessment': {
          const [, learner] = await loadLearner();
          if (!learner) return fail(401, 'Sign in to open the post-test.');
          const tierId = clean(url.searchParams.get('tier') || learner.tier, 60);
          if (tierId !== learner.tier) return fail(403, 'This post-test is not part of your enrollment.');
          if (!learner.lessonsComplete) return fail(409, 'Complete all required lessons before opening the post-test.');
          const key = await db.getJson(storeLib.paths.key(tierId));
          if (assessment.validateKey(key, tierId).length) return fail(503, 'The post-test is not available yet.');
          return send(200, { ok: true, tier: tierId, passThresholdPercent: assessment.PASS_THRESHOLD_PERCENT, items: assessment.publicItems(key) });
        }

        case 'assessment-submit': {
          const [id, learner] = await loadLearner();
          if (!learner) return fail(401, 'Sign in to submit the post-test.');
          if (!learner.lessonsComplete) return fail(409, 'Complete all required lessons before submitting the post-test.');
          const key = await db.getJson(storeLib.paths.key(learner.tier));
          if (assessment.validateKey(key, learner.tier).length) return fail(503, 'The post-test is not available yet.');
          const result = assessment.grade(key, data.answers);
          const previousBest = learner.postTest && learner.postTest.passed;
          learner.attempts = (learner.attempts || 0) + 1;
          if (!previousBest) learner.postTest = { passed: result.passed, scorePercent: result.scorePercent, correct: result.correct, total: result.total, gradedAt: new Date(now()).toISOString() };
          await db.putJson(storeLib.paths.learner(id), learner);
          return send(200, { ok: true, correct: result.correct, total: result.total, scorePercent: result.scorePercent, passed: result.passed || Boolean(previousBest), thresholdPercent: result.thresholdPercent, review: result.review, message: result.passed ? 'You passed the post-test. Submit the learner evaluation to unlock your certificate.' : 'A score of at least 80% is required. You may review the rationales and try again.' });
        }

        case 'evaluation': {
          const [id, learner] = await loadLearner();
          if (!learner) return fail(401, 'Sign in to submit the learner evaluation.');
          if (!learner.postTest || !learner.postTest.passed) return fail(409, 'Pass the post-test before submitting the learner evaluation.');
          const v = evaluation.validateEvaluation(data);
          if (v.errors.length) return fail(400, 'Please complete every evaluation question.', { errors: v.errors });
          learner.evaluation = { ...v.value, submittedAt: new Date(now()).toISOString() };
          await db.putJson(storeLib.paths.learner(id), learner);
          return send(200, { ok: true, message: 'Thank you. Your evaluation was submitted.', gate: evaluation.certificateGate(learner) });
        }

        case 'certificate': {
          const [id, learner] = await loadLearner();
          if (!learner) return fail(401, 'Sign in to get your certificate.');
          const gate = evaluation.certificateGate(learner);
          if (!gate.unlocked) return fail(409, 'Your certificate unlocks after all required lessons, a post-test score of at least 80%, and the learner evaluation.', { missing: gate.missing });
          const tier = catalogLib.tierById(catalog, learner.tier);
          let cert = learner.certificateId ? await db.getJson(storeLib.paths.certificate(learner.certificateId)) : null;
          if (!cert) {
            let cid = certificate.newCertificateId(random);
            for (let i = 0; i < 5 && (await db.getJson(storeLib.paths.certificate(cid))); i++) cid = certificate.newCertificateId(random);
            cert = certificate.buildCertificate({ id: cid, learner, tier, nowMs: now() });
            await db.putJson(storeLib.paths.certificate(cid), cert, { overwrite: false });
            learner.certificateId = cid;
            await db.putJson(storeLib.paths.learner(id), learner);
          }
          return send(200, { ok: true, certificate: cert, html: certificate.certificateHtml(cert) });
        }

        case 'certificate-file': {
          const [, learner] = await loadLearner();
          if (!learner || !learner.certificateId) return fail(404, 'No certificate is available.');
          const cert = await db.getJson(storeLib.paths.certificate(learner.certificateId));
          if (!cert) return fail(404, 'No certificate is available.');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
          return res.end(certificate.certificateHtml(cert));
        }

        case 'verify': {
          const cid = clean(url.searchParams.get('id'), 40).toUpperCase();
          if (!certificate.ID_RE.test(cid)) return send(200, { ok: true, found: false, status: 'not_found' });
          const cert = await db.getJson(storeLib.paths.certificate(cid));
          return send(200, { ok: true, ...certificate.publicVerification(cert) });
        }

        case 'module': {
          const [, learner] = await loadLearner();
          if (!learner) return fail(401, 'Sign in to open course modules.');
          const tierId = clean(url.searchParams.get('tier') || learner.tier, 60);
          const moduleId = clean(url.searchParams.get('module'), 10);
          if (tierId !== learner.tier) return fail(403, 'This module is not part of your enrollment.');
          const tier = catalogLib.tierById(catalog, tierId);
          if (!tier || !tier.modules.some(m => m.id === moduleId)) return fail(400, 'Unknown module.');
          if (moduleId.endsWith('.1')) {
            return send(200, { ok: true, tier: tierId, moduleId, preview: true, url: tier.lesson1 });
          }
          const mod = await db.getJson(storeLib.paths.module(tierId, moduleId));
          if (!mod) return fail(503, 'This module is not available yet.');
          return send(200, { ok: true, tier: tierId, module: mod });
        }

        case 'study': {
          const [, learner] = await loadLearner();
          const requested = clean(url.searchParams.get('module'), 10);
          const requestedTier = clean(url.searchParams.get('tier') || 'foundations', 60);
          if (requested === '1.1' && requestedTier === 'foundations') {
            const free = require('./_course-lib/study-free.json');
            return send(200, { ok: true, tier: 'foundations', moduleId: '1.1', study: free });
          }
          if (!learner) return fail(401, 'Sign in to open course flashcards and recall prompts.');
          if (requestedTier !== learner.tier || learner.enrolled === false) return fail(403, 'This study material is not part of your enrollment.');
          if (requestedTier !== 'foundations' || !['1.2', '1.3', '1.4', '1.5'].includes(requested)) return fail(400, 'Unknown study module.');
          const mod = await db.getJson(storeLib.paths.module(requestedTier, requested));
          if (!mod || !mod.study) return fail(503, 'This study material is not available yet.');
          return send(200, { ok: true, tier: requestedTier, moduleId: requested, study: mod.study });
        }

        case 'audio': {
          const [, learner] = await loadLearner();
          return await audioLib.serveAudio({ req, res, url, env, learner, db, send, fail });
        }

        case 'companion-textbook': {
          const [, learner] = await loadLearner();
          return await textbookLib.serveCompanionTextbook({ res, env, learner, blobGet, fail });
        }

        case 'workbook': {
          const [, learner] = await loadLearner();
          if (!learner) return fail(401, 'Sign in to download the workbook.');
          const tierId = clean(url.searchParams.get('tier') || learner.tier, 60);
          if (tierId !== learner.tier) return fail(403, 'This workbook is not part of your enrollment.');
          const rec = await db.getJson(storeLib.paths.workbook(tierId));
          if (!rec || !rec.pdfBase64) return fail(503, 'The workbook is not available yet.');
          const buf = Buffer.from(rec.pdfBase64, 'base64');
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', 'attachment; filename="' + (rec.filename || 'workbook.pdf') + '"');
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return res.end(buf);
        }

        case 'certificate-pdf': {
          const [, learner] = await loadLearner();
          if (!learner || !learner.certificateId) return fail(404, 'No certificate is available.');
          const cert = await db.getJson(storeLib.paths.certificate(learner.certificateId));
          if (!cert) return fail(404, 'No certificate is available.');
          const buf = pdf.certificatePdf(cert);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', 'attachment; filename="' + cert.id + '.pdf"');
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return res.end(buf);
        }

        default:
          return fail(404, 'Unknown course action.');
      }
    } catch (e) {
      console.error('courses: request failed', { action, type: e && e.name });
      return fail(503, 'Course services are temporarily unavailable. Please try again shortly.');
    }

    function progressOf(learner) {
      return {
        lessonsComplete: Boolean(learner.lessonsComplete),
        completedModules: learner.completedModules || [],
        postTestPassed: Boolean(learner.postTest && learner.postTest.passed),
        postTestScorePercent: learner.postTest ? learner.postTest.scorePercent : null,
        evaluationSubmitted: Boolean(learner.evaluation && learner.evaluation.submittedAt),
        certificateIssued: Boolean(learner.certificateId),
        certificateId: learner.certificateId || null,
      };
    }

    async function fulfillCheckout(sessionId, { requireMock }) {
      const rec = sessionId ? await db.getJson(storeLib.paths.checkout(sessionId)) : null;
      if (!rec) return { ok: false, status: 404, message: 'Checkout session not found.' };
      if (requireMock && rec.mode !== 'mock') return { ok: false, status: 404, message: 'Checkout session not found.' };
      if (rec.status === 'complete' && rec.learnerId) return { ok: true, learnerId: rec.learnerId };
      const hash = auth.emailHash(secret(), rec.email);
      const idx = await db.getJson(storeLib.paths.emailIndex(hash));
      let lid = idx && auth.validLearnerId(idx.learnerId) ? idx.learnerId : 'lrn_' + random(12).toString('hex');
      let learner = await db.getJson(storeLib.paths.learner(lid));
      if (!learner) learner = { learnerId: lid, email: rec.email, name: rec.name, tier: rec.tier, enrolled: true, enrolledAt: new Date(now()).toISOString(), completedModules: [], lessonsComplete: false, attempts: 0, credentialMode: 'ics_completion' };
      learner.enrolled = true;
      if (!learner.name) learner.name = rec.name;
      if (rec.companionTextbook) learner.companionTextbook = true;
      await db.putJson(storeLib.paths.learner(lid), learner);
      await db.putJson(storeLib.paths.emailIndex(hash), { learnerId: lid });
      rec.status = 'complete';
      rec.learnerId = lid;
      rec.completedAt = new Date(now()).toISOString();
      await db.putJson(storeLib.paths.checkout(sessionId), rec);
      return { ok: true, learnerId: lid };
    }

    function paidAmountMatches(rec, session) {
      if (!rec || rec.totalUsd == null) return false;
      if (session.amount_total == null) return rec.mode === 'mock' || rec.mode === 'stripe_test' || rec.mode === 'stripe_live';
      return Number(session.amount_total) === Math.round(Number(rec.totalUsd) * 100);
    }
  };
}

// Vercel invokes the exported function; tests use createHandler with injected dependencies.
const handler = createHandler();
module.exports = handler;
module.exports.createHandler = createHandler;
module.exports.config = { api: { bodyParser: false } };
