'use strict';
// Private storage for course records. Production uses a PRIVATE Vercel Blob store (@vercel/blob ^2.8.0).
// Tests inject createMemoryStore(). Nothing here is ever served as a public static file.
//
// Private Blob layout (all under the private store, never public):
//   courses/keys/<tier>/key.json                 post-test item bank with answers and rationales
//   courses/learners/<learnerId>.json            learner record (progress, attempts, evaluation, certificate id)
//   courses/email-index/<hmac(email)>.json       email hash to learnerId (raw email is not used as a path)
//   courses/checkout/<sessionId>.json            checkout session to learner mapping
//   courses/webhook-events/<eventId>.json        idempotency claims for payment webhooks
//   courses/intake/<tier>/<intakeId>.json        waitlist and cohort application records
//   courses/certificates/<certificateId>.json    verifiable ICS Certificate of Completion records
//   courses/modules/<tier>/<moduleId>.json       paid module content (never a public static file)
//   courses/audio/foundations/module-1-<n>.mp3  paid narration for modules 1.2 through 1.5
//   courses/video/foundations/module-1-<n>.mp4  paid explainer video for modules 1.2 through 1.5
//   courses/video/foundations/module-1-<n>.en.vtt  paid explainer captions
//   courses/video/foundations/module-1-<n>-poster.jpg  paid explainer poster frame
//   courses/workbooks/<tier>/workbook.json       workbook PDF as base64, served only to enrolled learners

async function streamToString(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function createBlobStore({ blob } = {}) {
  const sdk = () => blob || require('@vercel/blob');
  return {
    kind: 'private-blob',
    async getJson(pathname) {
      const { get, BlobNotFoundError } = sdk();
      try {
        // useCache: false reads origin storage so progress, enrollment, and certificate writes are visible immediately.
        const res = await get(pathname, { access: 'private', useCache: false });
        if (!res || !res.stream) return null;
        return JSON.parse(await streamToString(res.stream));
      } catch (error) {
        if ((BlobNotFoundError && error instanceof BlobNotFoundError) || error?.name === 'BlobNotFoundError') return null;
        throw error;
      }
    },
    async putJson(pathname, value, { overwrite = true } = {}) {
      const { put } = sdk();
      try {
        await put(pathname, JSON.stringify(value), { access: 'private', addRandomSuffix: false, allowOverwrite: overwrite, contentType: 'application/json' });
        return true;
      } catch (error) {
        if (!overwrite && /already exists/i.test(String(error && error.message))) return false;
        throw error;
      }
    },
    // Conditional create: returns false if the path already exists (atomic claim).
    async claim(pathname, value = { claimed: true }) {
      return this.putJson(pathname, value, { overwrite: false });
    },
  };
}

function createMemoryStore(seed = {}) {
  const map = new Map(Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    kind: 'memory',
    map,
    async getJson(pathname) { return map.has(pathname) ? JSON.parse(map.get(pathname)) : null; },
    async putJson(pathname, value, { overwrite = true } = {}) {
      if (!overwrite && map.has(pathname)) return false;
      map.set(pathname, JSON.stringify(value));
      return true;
    },
    async claim(pathname, value = { claimed: true }) { return this.putJson(pathname, value, { overwrite: false }); },
  };
}

const paths = {
  key: tier => 'courses/keys/' + tier + '/key.json',
  learner: id => 'courses/learners/' + id + '.json',
  emailIndex: hash => 'courses/email-index/' + hash + '.json',
  checkout: sessionId => 'courses/checkout/' + sessionId + '.json',
  webhookEvent: id => 'courses/webhook-events/' + id + '.json',
  intake: (tier, id) => 'courses/intake/' + tier + '/' + id + '.json',
  certificate: id => 'courses/certificates/' + id + '.json',
  module: (tier, moduleId) => 'courses/modules/' + tier + '/' + moduleId + '.json',
  workbook: tier => 'courses/workbooks/' + tier + '/workbook.json',
};

module.exports = { createBlobStore, createMemoryStore, paths };

const fs = require('node:fs');
const path = require('node:path');

// Draft/local fallback: read the private seed when the private Blob object is absent.
// The seed directory is excluded from public deployment by .vercelignore.
function readSeedJson(pathname) {
  // COURSES_PRIVATE_SEED_DIR lets local tests read the private seed from outside the public repository.
  const seedRoot = process.env.COURSES_PRIVATE_SEED_DIR ? path.resolve(process.env.COURSES_PRIVATE_SEED_DIR) : path.join(__dirname, '..', '..', 'private-blob-seed');
  const file = path.join(seedRoot, pathname);
  if (!file.startsWith(seedRoot + path.sep)) return null;
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function withSeedFallback(store) {
  return {
    kind: store.kind,
    async getJson(pathname) {
      const value = await store.getJson(pathname);
      if (value !== null && value !== undefined) return value;
      if (process.env.VERCEL_ENV === 'production') return null;
      return readSeedJson(pathname);
    },
    putJson: (...args) => store.putJson(...args),
    claim: (...args) => store.claim(...args),
    // Private audio and video have no seed fallback.
    ...(typeof store.getAudio === 'function' ? { getAudio: (...args) => store.getAudio(...args) } : {}),
    ...(typeof store.getVideo === 'function' ? { getVideo: (...args) => store.getVideo(...args) } : {}),
  };
}

module.exports.readSeedJson = readSeedJson;
module.exports.withSeedFallback = withSeedFallback;
