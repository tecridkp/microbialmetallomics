'use strict';
// Course catalog loader and credential-mode lock. DRAFT ONLY scaffold.
const fs = require('node:fs');
const path = require('node:path');

const EXPECTED_MODE = 'ics_completion';
const CATALOG_PATH = path.join(__dirname, '..', '..', 'course-src', 'catalog.json');

const DISCLOSURE = Object.freeze({
  heading: 'ICS Certificate of Completion',
  paragraphs: Object.freeze([
    'This course is for educational and scientific research purposes only and does not constitute medical advice, diagnosis, or treatment. Complete all required lessons, score at least 80% on the post-test, and submit the learner evaluation to receive an Institute of Contaminant Standards Certificate of Completion.',
    "This course offers no CME, CEU, or other accredited continuing education credit. Completion cannot be converted to credit later. Any future accredited offering will require formal provider approval and separate enrollment and completion under the approved provider's terms.",
  ]),
});

function disclosureText() {
  return DISCLOSURE.heading + '\n\n' + DISCLOSURE.paragraphs.join('\n\n');
}

function validateCatalog(catalog) {
  const errors = [];
  if (!catalog || typeof catalog !== 'object') return ['catalog is not an object'];
  if (catalog.credentialMode !== EXPECTED_MODE) errors.push('credentialMode must be "ics_completion"');
  const d = catalog.disclosure || {};
  if (d.heading !== DISCLOSURE.heading || !Array.isArray(d.paragraphs) || d.paragraphs.length !== 2 ||
      d.paragraphs[0] !== DISCLOSURE.paragraphs[0] || d.paragraphs[1] !== DISCLOSURE.paragraphs[1]) {
    errors.push('disclosure block differs from the locked Section 4.1 text');
  }
  const tiers = Array.isArray(catalog.tiers) ? catalog.tiers : [];
  const expected = [
    ['foundations', 249, 349, true],
    ['clinical-translational', 495, 695, false],
    ['systems-disease-signatures', 795, 1095, false],
    ['research-seminar', 1295, 1695, false],
  ];
  if (tiers.length !== 4) errors.push('catalog must define exactly 4 tiers');
  expected.forEach(([id, founding, standard, purchasable], i) => {
    const t = tiers[i];
    if (!t || t.id !== id) { errors.push('tier ' + (i + 1) + ' must be ' + id); return; }
    if (t.slug !== '/courses/' + id) errors.push(id + ' slug mismatch');
    if (t.priceFoundingUsd !== founding || t.priceStandardUsd !== standard) errors.push(id + ' price mismatch');
    if (Boolean(t.purchasable) !== purchasable) errors.push(id + ' purchasable flag mismatch');
  });
  const b = catalog.bundle || {};
  if (b.priceFoundingUsd !== 2195 || b.priceStandardUsd !== 2995) errors.push('bundle price mismatch');
  if (b.purchasable) errors.push('bundle must not be purchasable on December 30');
  return errors;
}

// course-src is excluded from deployment; the generated runtime copy is bundled with the API.
const RUNTIME_CATALOG = require('./catalog.json');

function loadCatalog(catalogPath) {
  if (!catalogPath) {
    if (fs.existsSync(CATALOG_PATH)) catalogPath = CATALOG_PATH;
    else {
      const catalog = JSON.parse(JSON.stringify(RUNTIME_CATALOG));
      const errors = validateCatalog(catalog);
      if (errors.length) {
        const err = new Error('Course catalog failed validation: ' + errors.join('; '));
        err.catalogErrors = errors;
        throw err;
      }
      return catalog;
    }
  }
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const errors = validateCatalog(catalog);
  if (errors.length) {
    const err = new Error('Course catalog failed validation: ' + errors.join('; '));
    err.catalogErrors = errors;
    throw err;
  }
  return catalog;
}

function tierById(catalog, id) {
  return (catalog.tiers || []).find(t => t.id === id) || null;
}

// Founding launch price applies through January 31, 2027 (UTC); standard price from February 1, 2027.
function priceFor(item, nowMs) {
  const standardFrom = Date.UTC(2027, 1, 1);
  return nowMs >= standardFrom
    ? { amountUsd: item.priceStandardUsd, pricePhase: 'standard' }
    : { amountUsd: item.priceFoundingUsd, pricePhase: 'founding' };
}

function publicCatalog(catalog, nowMs) {
  return {
    credentialMode: catalog.credentialMode,
    disclosure: disclosureText(),
    tiers: catalog.tiers.map(t => ({
      id: t.id, tier: t.tier, title: t.title, slug: t.slug, contactHours: t.contactHours,
      priceFoundingUsd: t.priceFoundingUsd, priceStandardUsd: t.priceStandardUsd,
      currentPriceUsd: priceFor(t, nowMs).amountUsd,
      purchasable: Boolean(t.purchasable), enrollment: t.enrollment,
    })),
    bundle: { id: catalog.bundle.id, priceFoundingUsd: catalog.bundle.priceFoundingUsd, priceStandardUsd: catalog.bundle.priceStandardUsd, purchasable: false },
  };
}

module.exports = { EXPECTED_MODE, CATALOG_PATH, DISCLOSURE, disclosureText, validateCatalog, loadCatalog, tierById, priceFor, publicCatalog };
