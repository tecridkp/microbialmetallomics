'use strict';
// Verifiable ICS Certificate of Completion records. Opaque certificate IDs, no learner email stored in the record.
const { randomBytes } = require('node:crypto');
const { disclosureText } = require('./catalog.cjs');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_RE = /^ICS-MM-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

function newCertificateId(random = randomBytes) {
  const bytes = random(12);
  let s = '';
  for (let i = 0; i < 12; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return 'ICS-MM-' + s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8, 12);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function buildCertificate({ id, learner, tier, nowMs }) {
  const completedOn = new Date(nowMs).toISOString().slice(0, 10);
  return {
    id,
    credentialMode: 'ics_completion',
    credential: 'Institute of Contaminant Standards Certificate of Completion',
    learnerName: learner.name,
    tierId: tier.id,
    tier: tier.tier,
    courseTitle: tier.title,
    contactHours: tier.contactHours,
    postTestScorePercent: learner.postTest.scorePercent,
    completedOn,
    issuedAt: new Date(nowMs).toISOString(),
    status: 'valid',
    disclosure: disclosureText(),
    verifyUrl: 'https://microbialmetallomics.com/courses/verify?id=' + id,
  };
}

function certificateHtml(cert) {
  const paras = cert.disclosure.split('\n\n');
  return '<!DOCTYPE html><html lang="en-US"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow">' +
    '<title>' + esc(cert.credential) + '</title></head><body style="font-family:Georgia,serif;max-width:48rem;margin:3rem auto;padding:0 1.5rem">' +
    '<h1>' + esc(cert.credential) + '</h1>' +
    '<p>This certifies that</p><p style="font-size:1.6rem"><strong>' + esc(cert.learnerName) + '</strong></p>' +
    '<p>completed <strong>Tier ' + esc(cert.tier) + ': ' + esc(cert.courseTitle) + '</strong> (' + esc(cert.contactHours) + ' contact hours) on ' + esc(cert.completedOn) + '.</p>' +
    '<p>Certificate ID: ' + esc(cert.id) + '<br>Verify at <a href="' + esc(cert.verifyUrl) + '">' + esc(cert.verifyUrl) + '</a></p>' +
    '<hr><p><strong>' + esc(paras[0]) + '</strong></p><p>' + esc(paras[1]) + '</p><p>' + esc(paras[2]) + '</p>' +
    '</body></html>';
}

// Public verification view: never returns learner email or internal learner id.
function publicVerification(cert) {
  if (!cert) return { found: false, status: 'not_found' };
  return {
    found: true,
    status: cert.status === 'revoked' ? 'revoked' : 'valid',
    id: cert.id,
    learnerName: cert.learnerName,
    courseTitle: 'Tier ' + cert.tier + ': ' + cert.courseTitle,
    contactHours: cert.contactHours,
    completedOn: cert.completedOn,
    credential: cert.credential,
    credentialMode: cert.credentialMode,
    disclosure: cert.disclosure,
  };
}

module.exports = { ID_RE, newCertificateId, buildCertificate, certificateHtml, publicVerification };
