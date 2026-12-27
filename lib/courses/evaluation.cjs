'use strict';
// Mandatory learner evaluation gate before certificate issuance.

function validateEvaluation(data) {
  const errors = [];
  const likert = v => Number.isInteger(v) && v >= 1 && v <= 5;
  if (!likert(data.objectivesMet)) errors.push('objectivesMet must be an integer from 1 to 5');
  if (!likert(data.commercialBiasFree)) errors.push('commercialBiasFree must be an integer from 1 to 5');
  const text = typeof data.intendedApplication === 'string' ? data.intendedApplication.trim() : '';
  if (text.length < 10 || text.length > 2000) errors.push('intendedApplication must be 10 to 2000 characters');
  return { errors, value: { objectivesMet: data.objectivesMet, commercialBiasFree: data.commercialBiasFree, intendedApplication: text } };
}

function certificateGate(learner) {
  const missing = [];
  if (!learner || !learner.enrolled) missing.push('enrollment');
  if (!learner || !learner.lessonsComplete) missing.push('lessons');
  if (!learner || !learner.postTest || !learner.postTest.passed) missing.push('post_test_80_percent');
  if (!learner || !learner.evaluation || !learner.evaluation.submittedAt) missing.push('learner_evaluation');
  return { unlocked: missing.length === 0, missing };
}

module.exports = { validateEvaluation, certificateGate };
