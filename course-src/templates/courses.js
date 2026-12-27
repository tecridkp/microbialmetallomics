/* Course suite client. Holds no answer keys and no paid content. DRAFT ONLY scaffold. */
(function () {
  'use strict';
  var API = '/api/courses/';
  function status(form, text) { var el = form.querySelector('.course-form-status'); if (el) el.textContent = text; }
  function post(action, data) {
    return fetch(API + action, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); });
  }
  function formData(form) {
    var out = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      if (el.type === 'checkbox') { out[el.name] = el.checked; }
      else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
      else { out[el.name] = el.value; }
    });
    return out;
  }
  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    var kind = form.getAttribute && form.getAttribute('data-course-form');
    if (!kind) return;
    ev.preventDefault();
    if (kind === 'verify') {
      var id = (form.elements.id.value || '').trim();
      fetch(API + 'verify?id=' + encodeURIComponent(id), { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var box = document.querySelector('[data-verify-result]');
          if (!box) return;
          box.textContent = '';
          var p = document.createElement('p');
          if (j.found && j.status === 'valid') {
            p.textContent = 'Valid certificate. ' + j.courseTitle + '. Completed ' + j.completedOn + '. ' + j.credential;
          } else if (j.found && j.status === 'revoked') {
            p.textContent = 'This certificate has been revoked and is not valid.';
          } else {
            p.textContent = 'No certificate was found for that ID.';
          }
          box.appendChild(p);
        }).catch(function () { status(form, 'Verification is temporarily unavailable.'); });
      return;
    }
    var data = formData(form);
    if (form.getAttribute('data-tier')) data.tier = form.getAttribute('data-tier');
    if (kind === 'evaluation') {
      data.objectivesMet = Number(data.objectivesMet); data.commercialBiasFree = Number(data.commercialBiasFree);
    }
    if (kind === 'assessment') {
      var answers = {};
      Array.prototype.forEach.call(form.querySelectorAll('[data-item]'), function (fs) {
        var picked = fs.querySelector('input:checked');
        if (picked) answers[fs.getAttribute('data-item')] = picked.value;
      });
      data = { answers: answers };
    }
    var action = kind === 'assessment' ? 'assessment-submit' : kind;
    status(form, 'Sending...');
    post(action, data).then(function (j) {
      status(form, j.message || (j.ok ? 'Done.' : 'The request could not be completed.'));
      if ((kind === 'assessment' || kind === 'evaluation') && j.ok) refreshPortal();
    }).catch(function () { status(form, 'The request could not be completed. Please try again.'); });
  });
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('[data-checkout-start]');
    if (btn) {
      var box = btn.closest('[data-course-checkout]');
      var addon = box.querySelector('[data-checkout-addon]');
      var note = box.querySelector('.course-form-status');
      post('checkout', { tier: box.getAttribute('data-tier'), companionTextbook: !!(addon && addon.checked) })
        .then(function (j) { if (note) note.textContent = j.message || ''; if (j.ok && j.checkoutUrl) window.location.assign(j.checkoutUrl); })
        .catch(function () { if (note) note.textContent = 'Checkout is temporarily unavailable.'; });
    }
    var issue = ev.target.closest && ev.target.closest('[data-certificate-issue]');
    if (issue) {
      post('certificate', {}).then(function (j) {
        var out = document.querySelector('[data-certificate-output]');
        if (out) out.textContent = j.ok ? ('Certificate ID: ' + j.certificate.id) : (j.message || '');
      });
    }
  });
  function show(sel, on) { var el = document.querySelector(sel); if (el) el.hidden = !on; }
  var completedModules = [];
  function addCompletion(li, id) {
    var done = document.createElement('button');
    done.type = 'button';
    done.className = 'volume-btn volume-btn-secondary';
    done.setAttribute('data-complete-module', id);
    done.textContent = completedModules.indexOf(id) >= 0 ? 'Module ' + id + ' completed' : 'Mark module ' + id + ' complete';
    done.disabled = completedModules.indexOf(id) >= 0;
    li.appendChild(document.createTextNode(' '));
    li.appendChild(done);
  }
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('[data-complete-module]');
    if (!btn) return;
    btn.disabled = true;
    post('lesson-complete', { moduleId: btn.getAttribute('data-complete-module') }).then(function (j) {
      if (j.ok) {
        btn.textContent = 'Module ' + btn.getAttribute('data-complete-module') + ' completed';
        refreshPortal();
      } else {
        btn.disabled = false;
        btn.textContent = j.message || 'Could not save progress. Try again.';
      }
    }).catch(function () {
      btn.disabled = false;
      btn.textContent = 'Could not save progress. Try again.';
    });
  });

  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (!form.getAttribute || form.getAttribute('data-course-form') !== 'preview-enroll') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    status(form, 'Starting test enrollment...');
    post('checkout', {
      tier: 'foundations',
      name: form.elements.name.value,
      email: form.elements.email.value,
      companionTextbook: form.elements.companionTextbook.checked
    }).then(function (j) {
      if (!j.ok) throw new Error(j.message || 'Test enrollment is unavailable.');
      if (j.mode !== 'mock') throw new Error('Test enrollment is unavailable.');
      return post('mock-complete', { sessionId: j.sessionId }).then(function (m) {
        if (!m.ok) throw new Error(m.message || 'Test enrollment is unavailable.');
        form.hidden = true;
        status(form, '');
        refreshPortal();
      });
    }).catch(function (e) {
      status(form, e.message || 'Test enrollment is unavailable.');
    }).then(function () { btn.disabled = false; });
  }, true);

  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (!form.getAttribute || form.getAttribute('data-course-form') !== 'review-enroll') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    status(form, 'Checking review access...');
    post('review-enroll', {
      name: form.elements.name.value,
      email: form.elements.email.value,
      accessCode: form.elements.accessCode.value
    }).then(function (j) {
      if (!j.ok) throw new Error(j.message || 'Review access is unavailable.');
      form.hidden = true;
      status(form, '');
      refreshPortal();
    }).catch(function (e) {
      status(form, e.message || 'Review access is unavailable.');
    }).then(function () { btn.disabled = false; });
  }, true);

  function initReview() {
    var form = document.querySelector('[data-course-form="review-enroll"]');
    if (!form) return;
    fetch(API + 'config', { credentials: 'same-origin' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (j) {
      if (!j || !j.reviewAccess) return;
      fetch(API + 'progress', { credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) form.hidden = false;
      }).catch(function () {});
    }).catch(function () {});
  }

  function initPreview() {
    var form = document.querySelector('[data-course-form="preview-enroll"]');
    var links = document.querySelectorAll('[data-preview-link]');
    if (!form && !links.length) return;
    fetch(API + 'config', { credentials: 'same-origin' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (j) {
      if (!j || !j.previewEnrollment) return;
      links.forEach(function (link) { link.hidden = false; });
      if (form) {
        fetch(API + 'progress', { credentials: 'same-origin' }).then(function (r) {
          if (!r.ok) form.hidden = false;
        }).catch(function () {});
      }
    }).catch(function () {});
  }

  function refreshPortal() {
    if (!document.querySelector('[data-portal]')) return;
    fetch(API + 'progress', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.ok) return;
      completedModules = (j.progress && j.progress.completedModules) || [];
      show('[data-portal-progress]', true);
      show('[data-portal-modules]', true);
      loadModules();
      var p = j.progress || {};
      [['lessons', p.lessonsComplete], ['posttest', p.postTestPassed], ['evaluation', p.evaluationSubmitted], ['certificate', p.certificateIssued]].forEach(function (pair) {
        var li = document.querySelector('[data-step="' + pair[0] + '"]'); if (li) li.setAttribute('data-done', pair[1] ? 'true' : 'false');
      });
      show('[data-portal-posttest]', !!p.lessonsComplete && !p.postTestPassed);
      show('[data-portal-evaluation]', !!p.postTestPassed && !p.evaluationSubmitted);
      show('[data-portal-certificate]', !!p.postTestPassed && !!p.evaluationSubmitted);
      if (p.lessonsComplete && !p.postTestPassed) loadAssessment();
    }).catch(function () {});
  }
  
  function loadModules() {
    var list = document.querySelector('[data-module-list]');
    if (!list || list.getAttribute('data-loaded')) return;
    list.setAttribute('data-loaded', 'true');
    ['1.1', '1.2', '1.3', '1.4', '1.5'].forEach(function (id) {
      var li = document.createElement('li');
      if (id === '1.1') {
        var a = document.createElement('a');
        a.href = '/courses/foundations/lesson-1';
        a.textContent = 'Module 1.1: What Is Microbial Metallomics? (free preview)';
        li.appendChild(a);
      } else {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'volume-btn volume-btn-secondary';
        b.setAttribute('data-open-module', id);
        b.textContent = 'Open module ' + id;
        li.appendChild(b);
      }
      addCompletion(li, id);
      list.appendChild(li);
    });
  }
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('[data-open-module]');
    if (!btn) return;
    var id = btn.getAttribute('data-open-module');
    fetch(API + 'module?tier=foundations&module=' + encodeURIComponent(id), { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
      var view = document.querySelector('[data-module-view]');
      if (!view) return;
      view.textContent = '';
      if (!j || !j.ok || !j.module) { view.textContent = (j && j.message) || 'This module is not available.'; return; }
      var m = j.module;
      var h = document.createElement('h3');
      h.textContent = 'Module ' + m.moduleId + ': ' + m.title;
      view.appendChild(h);
      (m.sections || []).forEach(function (sec) {
        var sh = document.createElement('h4');
        sh.textContent = sec.h;
        view.appendChild(sh);
        (sec.p || []).forEach(function (para) {
          var p = document.createElement('p');
          p.textContent = para;
          view.appendChild(p);
        });
      });
    }).catch(function () {});
  });

  function loadAssessment() {
    var form = document.querySelector('[data-course-form="assessment"]');
    if (!form || form.getAttribute('data-loaded')) return;
    fetch(API + 'assessment?tier=foundations', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.ok) return;
      form.setAttribute('data-loaded', 'true');
      (j.items || []).forEach(function (item, idx) {
        var fs = document.createElement('fieldset'); fs.setAttribute('data-item', item.id);
        var lg = document.createElement('legend'); lg.textContent = (idx + 1) + '. ' + item.prompt; fs.appendChild(lg);
        item.options.forEach(function (o) {
          var lab = document.createElement('label'); lab.className = 'course-check';
          var inp = document.createElement('input'); inp.type = 'radio'; inp.name = 'item-' + item.id; inp.value = o.id;
          lab.appendChild(inp); lab.appendChild(document.createTextNode(' ' + o.text)); fs.appendChild(lab);
        });
        form.appendChild(fs);
      });
      var b = document.createElement('button'); b.type = 'submit'; b.className = 'volume-btn volume-btn-primary'; b.textContent = 'Submit post-test'; form.appendChild(b);
      var s = document.createElement('p'); s.className = 'course-form-status'; s.setAttribute('role', 'status'); form.appendChild(s);
    }).catch(function () {});
  }
  function initVerifyFromUrl() {
    var form = document.querySelector('[data-course-form="verify"]');
    if (!form || !window.URLSearchParams) return;
    var id = (new URLSearchParams(window.location.search).get('id') || '').trim().toUpperCase();
    if (!id) return;
    form.elements.id.value = id.slice(0, 40);
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  function init() { refreshPortal(); initPreview(); initReview(); initVerifyFromUrl(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
