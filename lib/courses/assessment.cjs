'use strict';
// Server-side post-test grading. The answer key lives only in private Blob (courses/keys/<tier>/key.json).
const PASS_THRESHOLD_PERCENT = 80;

function validateKey(key, tierId) {
  const errors = [];
  if (!key || typeof key !== 'object') return ['key missing'];
  if (key.tier !== tierId) errors.push('key tier mismatch');
  if (key.credentialMode !== 'ics_completion') errors.push('key credentialMode must be ics_completion');
  if (!Array.isArray(key.items) || key.items.length < 10) errors.push('key must contain at least 10 items');
  const ids = new Set();
  for (const item of key.items || []) {
    if (!item.id || ids.has(item.id)) errors.push('duplicate or missing item id');
    ids.add(item.id);
    const optIds = (item.options || []).map(o => o.id);
    if (optIds.length < 2 || !optIds.includes(item.answer)) errors.push('item ' + item.id + ' has no valid answer');
  }
  return errors;
}

// Public view: prompts and options only. Never includes answer, rationale, or scoring data.
function publicItems(key) {
  return key.items.map(item => ({ id: item.id, prompt: item.prompt, options: item.options.map(o => ({ id: o.id, text: o.text })) }));
}

function grade(key, answers) {
  const given = answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : {};
  let correct = 0;
  const review = [];
  for (const item of key.items) {
    const picked = typeof given[item.id] === 'string' ? given[item.id] : null;
    const ok = picked !== null && picked === item.answer;
    if (ok) correct++;
    review.push({ id: item.id, correct: ok, rationale: item.rationale || '' });
  }
  const total = key.items.length;
  // Integer comparison avoids floating point edge cases: correct/total >= 80%.
  const passed = correct * 100 >= PASS_THRESHOLD_PERCENT * total;
  const scorePercent = Math.round((correct / total) * 1000) / 10;
  return { correct, total, scorePercent, passed, thresholdPercent: PASS_THRESHOLD_PERCENT, review };
}

module.exports = { PASS_THRESHOLD_PERCENT, validateKey, publicItems, grade };
