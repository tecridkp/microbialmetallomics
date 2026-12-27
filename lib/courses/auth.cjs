'use strict';
// Signed HttpOnly session cookie and HMAC email magic-link recovery for the course portal.
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

const COOKIE = 'mm_course_session';
const SESSION_TTL_S = 12 * 3600;
const MAGIC_TTL_S = 30 * 60;

function hmac(secret, value) {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

function signToken(secret, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + hmac(secret, body);
}

function verifyToken(secret, token, nowMs) {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !/^[\w-]+$/.test(parts[0]) || !/^[\w-]+$/.test(parts[1])) return null;
  if (!safeEqual(parts[1], hmac(secret, parts[0]))) return null;
  try {
    const value = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!value || typeof value !== 'object' || !Number.isInteger(value.exp)) return null;
    if (value.exp * 1000 <= nowMs) return null;
    return value;
  } catch { return null; }
}

function issueSession(secret, learnerId, nowMs) {
  return signToken(secret, { t: 'session', lid: learnerId, exp: Math.floor(nowMs / 1000) + SESSION_TTL_S });
}

function issueMagicLink(secret, learnerId, nowMs, nonce = randomBytes(12).toString('hex')) {
  return signToken(secret, { t: 'magic', lid: learnerId, nonce, exp: Math.floor(nowMs / 1000) + MAGIC_TTL_S });
}

function readSession(secret, learnerIdCheck, cookieHeader, nowMs) {
  const cookies = String(cookieHeader || '').split(/;\s*/);
  for (const c of cookies) {
    const i = c.indexOf('=');
    if (i > 0 && c.slice(0, i) === COOKIE) {
      const v = verifyToken(secret, decodeURIComponent(c.slice(i + 1)), nowMs);
      if (v && v.t === 'session' && learnerIdCheck(v.lid)) return v.lid;
    }
  }
  return null;
}

function sessionCookie(token, { secure = true } = {}) {
  return COOKIE + '=' + encodeURIComponent(token) + '; Path=/; Max-Age=' + SESSION_TTL_S + '; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
}

function emailHash(secret, email) {
  return hmac(secret, 'email:' + String(email).trim().toLowerCase());
}

function validLearnerId(id) { return typeof id === 'string' && /^lrn_[a-f0-9]{24}$/.test(id); }

module.exports = { COOKIE, SESSION_TTL_S, MAGIC_TTL_S, hmac, safeEqual, signToken, verifyToken, issueSession, issueMagicLink, readSession, sessionCookie, emailHash, validLearnerId };
