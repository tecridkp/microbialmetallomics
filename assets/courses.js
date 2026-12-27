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
  var foundationModules = [{"id": "1.1", "title": "What Is Microbial Metallomics?", "summary": "Metal-microbiome-host axis, metalloprotein ecology"}, {"id": "1.2", "title": "Essential and Toxic Metals in Biological Systems", "summary": "Fe, Zn, Cu, Mn, Ni, Se vs Pb, Cd, Hg, As; chemical speciation, bioavailability, and mismetallation"}, {"id": "1.3", "title": "The Human Microbiome and Metal Homeostasis", "summary": "Nutritional immunity, siderophores, microbial biosorption, gut barrier integrity"}, {"id": "1.4", "title": "Analytical Methods in Microbial Metallomics", "summary": "ICP-MS, metal speciation, 16S and shotgun metagenomics, contamination controls and analytical QA/QC"}, {"id": "1.5", "title": "Reading and Evaluating Metallomics Literature", "summary": "Study designs, confounders, dose-response, distinguishing association from causation, worked study appraisal"}];
  var enrolled = false;
  var latestProgress = {};
  var activeModule = null;
  var moduleRequest = 0;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function each(sel, fn, scope) {
    Array.prototype.forEach.call((scope || document).querySelectorAll(sel), fn);
  }
  function button(text, cls) {
    var b = el('button', cls, text);
    b.type = 'button';
    return b;
  }
  function isDone(id) { return completedModules.indexOf(id) >= 0; }

  function addCompletion(li, id, primary) {
    var done = button('', primary ? 'volume-btn volume-btn-primary' : 'volume-btn volume-btn-secondary');
    done.setAttribute('data-complete-module', id);
    if (primary) done.setAttribute('data-bar-complete', '');
    setCompletionLabel(done, id);
    li.appendChild(done);
    return done;
  }
  function setCompletionLabel(btn, id) {
    var bar = btn.hasAttribute('data-bar-complete');
    if (isDone(id)) {
      btn.textContent = bar ? 'Module completed' : 'Module ' + id + ' completed';
      btn.disabled = true;
    } else {
      btn.textContent = bar ? 'Mark module complete' : 'Mark module ' + id + ' complete';
    }
  }

  function completionMessage(btn, text, link) {
    var bar = btn.closest('.mm-lesson-bar');
    var box = bar ? bar.querySelector('[data-completion-status]') : null;
    if (!box) {
      var card = btn.closest('.mm-module-card');
      if (card) {
        box = card.querySelector('.mm-card-status');
        if (!box) {
          box = el('p', 'mm-card-status');
          box.setAttribute('role', 'status');
          card.appendChild(box);
        }
      }
    }
    if (!box) return false;
    box.textContent = text;
    if (link) {
      var a = el('a', '', ' Open the learner portal');
      a.href = '/courses/portal#access';
      box.appendChild(a);
    }
    return true;
  }

  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('[data-complete-module]');
    if (!btn || btn.disabled) return;
    var id = btn.getAttribute('data-complete-module');
    btn.disabled = true;
    post('lesson-complete', { moduleId: id }).then(function (j) {
      if (j.ok) {
        if (completedModules.indexOf(id) < 0) completedModules.push(id);
        enrolled = true;
        latestProgress = j.progress || latestProgress;
        if (j.progress && j.progress.completedModules) completedModules = j.progress.completedModules;
        completionMessage(btn, 'Module ' + id + ' saved as completed.');
        syncProgress();
        refreshPortal();
      } else {
        btn.disabled = false;
        var msg = j._status === 401 ? 'Open the learner portal to save your progress.' : (j.message || 'Could not save progress. Try again.');
        if (!completionMessage(btn, msg, j._status === 401)) btn.textContent = msg;
      }
    }).catch(function () {
      btn.disabled = false;
      var msg = 'Could not save progress. Try again.';
      if (!completionMessage(btn, msg)) btn.textContent = msg;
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

  function syncProgress() {
    var wrapper = document.querySelector('.mm-redesign');
    if (!wrapper) return;
    each('[data-course-progress]', function (box) {
      var tier = box.getAttribute('data-course-progress');
      var bar = box.querySelector('[role="progressbar"]');
      var total = Number(bar.getAttribute('aria-valuemax'));
      var count = tier === 'foundations' ? foundationModules.filter(function (m) { return isDone(m.id); }).length : 0;
      var pct = Math.round(count / total * 100);
      bar.setAttribute('aria-valuenow', String(count));
      each('[data-progress-text]', function (e) { e.textContent = count + ' of ' + total + ' modules completed'; }, box);
      each('[data-progress-percent]', function (e) { e.textContent = pct + '%'; }, box);
      each('[data-meter]', function (e) { e.style.width = pct + '%'; }, box);
      each('[data-segment]', function (e) {
        var id = e.getAttribute('data-segment');
        e.classList.toggle('is-done', tier === 'foundations' && isDone(id));
      }, box);
    });
    var classroom = document.querySelector('[data-classroom]');
    var scope = classroom || wrapper;
    var tierId = classroom ? classroom.getAttribute('data-classroom') : 'foundations';
    each('[data-curriculum]', function (li) {
      var id = li.getAttribute('data-curriculum');
      var initialFree = li.getAttribute('data-free') === 'true';
      var done = tierId === 'foundations' && isDone(id);
      var unlocked = tierId === 'foundations' && enrolled;
      var label = done ? 'Completed' : initialFree ? 'Free Preview' : unlocked ? 'Available' : 'Locked';
      li.setAttribute('data-state', done ? 'done' : initialFree ? 'free' : unlocked ? 'available' : 'locked');
      li.querySelector('[data-state-label]').textContent = label;
      li.querySelector('[data-mark]').textContent = done ? '\u2713' : id;
      var link = li.querySelector('a, button');
      if (activeModule && !classroom) {
        if (id === activeModule) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
    }, scope);

    each('[data-complete-module]', function (btn) {
      var id = btn.getAttribute('data-complete-module');
      setCompletionLabel(btn, id);
    });
    each('.course-module-list [data-module-card]', function (card) {
      var id = card.getAttribute('data-module-card');
      var done = isDone(id);
      card.setAttribute('data-state', done ? 'done' : 'available');
      card.querySelector('[data-card-state]').textContent = done ? 'Completed' : 'Not completed';
      var tag = card.querySelector('[data-card-state]');
      tag.className = 'mm-tag ' + (done ? 'mm-tag-free' : 'mm-tag-pending');
    });

    if (document.querySelector('[data-portal]') && enrolled) {
      var count = foundationModules.filter(function (m) { return isDone(m.id); }).length;
      var pct = Math.round(count / foundationModules.length * 100);
      var ring = document.querySelector('[data-ring]');
      if (ring) {
        ring.style.setProperty('--mm-progress', pct + '%');
        ring.setAttribute('aria-valuenow', String(count));
        ring.querySelector('[data-ring-text]').textContent = pct + '%';
      }
      each('[data-portal-progress-text]', function (e) { e.textContent = count + ' of 5 modules completed'; });
      var p = latestProgress;
      var states = {
        lessons: [!!p.lessonsComplete, true, '#modules'],
        posttest: [!!p.postTestPassed, !!p.lessonsComplete, '#posttest'],
        evaluation: [!!p.evaluationSubmitted, !!p.postTestPassed, '#evaluation'],
        certificate: [!!p.certificateIssued, !!p.postTestPassed && !!p.evaluationSubmitted, '#certificate']
      };
      each('[data-path]', function (li) {
        var st = states[li.getAttribute('data-path')];
        var state = li.querySelector('[data-path-state]');
        li.setAttribute('data-done', st[0] ? 'true' : 'false');
        state.textContent = '';
        if (st[0]) state.textContent = 'Completed';
        else if (st[1]) {
          var a = el('a', '', 'Available now');
          a.href = st[2];
          state.appendChild(a);
        } else {
          var defaults = {lessons:'Start with the free preview', posttest:'After all lessons', evaluation:'After passing the post-test', certificate:'After the evaluation'};
          state.textContent = defaults[li.getAttribute('data-path')];
        }
      });
    }
  }

  function refreshPortal() {
    if (!document.querySelector('[data-portal]')) return;
    fetch(API + 'progress', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.ok) return;
      enrolled = true;
      completedModules = (j.progress && j.progress.completedModules) || [];
      latestProgress = j.progress || {};
      show('[data-portal-guest]', false);
      show('[data-portal-progress]', true);
      show('[data-portal-modules]', true);
      var layout = document.querySelector('[data-portal-layout]');
      if (layout) layout.classList.add('is-enrolled');
      loadModules();
      var p = j.progress || {};
      [['lessons', p.lessonsComplete], ['posttest', p.postTestPassed], ['evaluation', p.evaluationSubmitted], ['certificate', p.certificateIssued]].forEach(function (pair) {
        var li = document.querySelector('[data-step="' + pair[0] + '"]'); if (li) li.setAttribute('data-done', pair[1] ? 'true' : 'false');
      });
      show('[data-portal-posttest]', !!p.lessonsComplete && !p.postTestPassed);
      show('[data-portal-evaluation]', !!p.postTestPassed && !p.evaluationSubmitted);
      show('[data-portal-certificate]', !!p.postTestPassed && !!p.evaluationSubmitted);
      syncProgress();
      if (p.lessonsComplete && !p.postTestPassed) loadAssessment();
      openHashModule();
    }).catch(function () {});
  }

  function loadModules() {
    var list = document.querySelector('[data-module-list]');
    if (!list || list.getAttribute('data-loaded')) return;
    list.setAttribute('data-loaded', 'true');
    foundationModules.forEach(function (m) {
      var id = m.id;
      var li = el('li', 'mm-module-card');
      li.setAttribute('data-module-card', id);
      var top = el('div', 'mm-module-card-top');
      top.appendChild(el('span', '', 'Module ' + id));
      var state = el('span', 'mm-tag mm-tag-pending', 'Not completed');
      state.setAttribute('data-card-state', '');
      top.appendChild(state);
      li.appendChild(top);
      li.appendChild(el('h3', '', m.title));
      li.appendChild(el('p', '', m.summary || ''));
      var actions = el('div', 'mm-module-card-actions');
      if (id === '1.1') {
        var a = el('a', 'volume-btn volume-btn-primary', 'Read free Lesson 1');
        a.href = '/courses/foundations/lesson-1';
        actions.appendChild(a);
      } else {
        var b = button('Open module ' + id, 'volume-btn volume-btn-primary');
        b.setAttribute('data-open-module', id);
        actions.appendChild(b);
      }
      addCompletion(actions, id, false);
      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function addList(parent, tag, values, cls) {
    var list = el(tag, cls || '');
    values.forEach(function (v) { list.appendChild(el('li', '', v)); });
    parent.appendChild(list);
    return list;
  }
  function readingSection(parent, title, cls) {
    var sec = el('section', 'volume-section ' + (cls || ''));
    sec.appendChild(el('h4', 'mm-module-heading', title));
    parent.appendChild(sec);
    return sec;
  }
  function sentence(text) {
    return String(text).trim().split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
  }

  function portalCurriculum() {
    var ol = el('ol', 'mm-curriculum');
    foundationModules.forEach(function (m) {
      var li = el('li');
      li.setAttribute('data-curriculum', m.id);
      li.setAttribute('data-free', m.id === '1.1' ? 'true' : 'false');
      var control;
      if (m.id === '1.1') {
        control = el('a');
        control.href = '/courses/foundations/lesson-1';
      } else {
        control = button('', '');
        control.setAttribute('data-open-module', m.id);
      }
      var mark = el('span', 'mm-curriculum-mark', m.id);
      mark.setAttribute('aria-hidden', 'true');
      mark.setAttribute('data-mark', '');
      var copy = el('span', 'mm-curriculum-copy');
      copy.appendChild(el('span', 'mm-curriculum-number', 'Module ' + m.id));
      copy.appendChild(el('span', 'mm-curriculum-title', m.title));
      var state = el('span', 'mm-curriculum-state', '');
      state.setAttribute('data-state-label', '');
      copy.appendChild(state);
      control.appendChild(mark);
      control.appendChild(copy);
      li.appendChild(control);
      ol.appendChild(li);
    });
    return ol;
  }

  var hashOpened = '';
  function openHashModule() {
    var match = /^#open-module-1-([2-5])$/.exec(window.location.hash);
    if (!match || !enrolled || hashOpened === window.location.hash) return;
    hashOpened = window.location.hash;
    openModule('1.' + match[1]);
  }
  window.addEventListener('hashchange', function () { hashOpened = ''; openHashModule(); });

  function openModule(id) {
    var request = ++moduleRequest;
    var view = document.querySelector('[data-module-view]');
    if (!view) return;
    fetch(API + 'module?tier=foundations&module=' + encodeURIComponent(id), { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
      if (request !== moduleRequest) return;
      view.textContent = '';
      if (!j || !j.ok || !j.module) { view.textContent = (j && j.message) || 'This module is not available.'; return; }
      var m = j.module;
      activeModule = m.moduleId;

      var top = el('div', 'mm-progress-top');
      top.setAttribute('data-course-progress', 'foundations');
      var labels = el('div', 'mm-progress-label');
      labels.appendChild(el('span', '', 'Tier 1 progress'));
      var pt = el('span', '', '');
      pt.setAttribute('data-progress-text', '');
      labels.appendChild(pt);
      top.appendChild(labels);
      var segs = el('div', 'mm-segments');
      segs.setAttribute('role', 'progressbar');
      segs.setAttribute('aria-label', 'Course progress');
      segs.setAttribute('aria-valuemin', '0');
      segs.setAttribute('aria-valuemax', '5');
      segs.setAttribute('aria-valuenow', '0');
      foundationModules.forEach(function (mod) {
        var seg = el('span', 'mm-segment');
        seg.setAttribute('data-segment', mod.id);
        segs.appendChild(seg);
      });
      top.appendChild(segs);
      view.appendChild(top);

      var classroom = el('div', 'mm-classroom');
      var nav = el('div', 'mm-classroom-nav');
      var side = el('aside', 'mm-sidebar');
      side.setAttribute('aria-label', 'Course curriculum');
      side.appendChild(el('p', 'volume-kicker', 'Tier 1 curriculum'));
      side.appendChild(portalCurriculum());
      var drawer = el('details', 'mm-drawer');
      drawer.appendChild(el('summary', '', 'Contents'));
      var dn = el('nav');
      dn.setAttribute('aria-label', 'Course curriculum');
      dn.appendChild(portalCurriculum());
      drawer.appendChild(dn);
      nav.appendChild(side);
      nav.appendChild(drawer);
      classroom.appendChild(nav);

      var reading = el('div', 'mm-reading');
      var intro = el('div', 'mm-lesson-intro');
      intro.appendChild(el('p', 'volume-kicker', 'Module ' + m.moduleId));
      var h = el('h3', 'mm-module-title', 'Module ' + m.moduleId + ': ' + m.title);
      h.tabIndex = -1;
      intro.appendChild(h);
      if (m.summary) intro.appendChild(el('p', 'volume-subtitle', m.summary));
      reading.appendChild(intro);

      var objectives = (m.objectives || []).map(function (o) { return typeof o === 'string' ? o : o.text; }).filter(Boolean);
      if (objectives.length) addList(readingSection(reading, 'Learning objectives', 'mm-objectives'), 'ol', objectives);

      var refs = m.references || [];
      (m.sections || []).forEach(function (sec) {
        var section = readingSection(reading, sec.h);
        (sec.p || []).forEach(function (para, pi) {
          var pp = el('p', '', para);
          if (pi === sec.p.length - 1) {
            (sec.cites || []).forEach(function (doi) {
              var index = -1;
              refs.forEach(function (r, ri) { if (r.doi === doi) index = ri; });
              if (index >= 0) {
                var sup = el('sup', 'citation');
                var a = el('a', '', '[' + (index + 1) + ']');
                a.href = '#portal-ref-' + (index + 1);
                a.setAttribute('aria-label', 'Reference ' + (index + 1));
                sup.appendChild(a);
                pp.appendChild(sup);
              }
            });
          }
          section.appendChild(pp);
        });
      });

      var takeaways = (m.sections || []).filter(function (sec) { return sec.p && sec.p.length; }).map(function (sec) { return sentence(sec.p[0]); });
      if (takeaways.length) addList(readingSection(reading, 'Key takeaways', 'mm-takeaways'), 'ul', takeaways);

      if ((m.keyTerms || []).length) {
        var check = readingSection(reading, 'Self-check questions');
        check.appendChild(el('p', '', 'Recall the meaning of each term, then reveal its definition from this module.'));
        var cards = el('ol', 'course-selfcheck');
        m.keyTerms.forEach(function (term, i) {
          var card = el('li', 'mm-selfcheck-card');
          card.appendChild(el('p', 'mm-selfcheck-number', 'Question ' + (i + 1) + ' of ' + m.keyTerms.length));
          card.appendChild(el('p', 'mm-selfcheck-question', 'What does ' + term[0] + ' mean in this module?'));
          var det = el('details', 'mm-reveal');
          det.appendChild(el('summary', '', 'Reveal definition'));
          var content = el('div');
          content.appendChild(el('p', '', term[1]));
          det.appendChild(content);
          card.appendChild(det);
          cards.appendChild(card);
        });
        check.appendChild(cards);
      }

      if ((m.workbook || []).length) addList(readingSection(reading, 'Workbook exercises', 'course-workbook'), 'ol', m.workbook);
      if (refs.length) {
        var rs = readingSection(reading, 'References');
        var rl = el('ol', 'reference-list course-refs');
        refs.forEach(function (r, i) {
          var li = el('li', '', (r.text || '') + ' ');
          li.id = 'portal-ref-' + (i + 1);
          if (r.doi) {
            var a = el('a', '', 'https://doi.org/' + r.doi);
            a.href = 'https://doi.org/' + r.doi;
            li.appendChild(a);
          }
          rl.appendChild(li);
        });
        rs.appendChild(rl);
      }

      var bar = el('div', 'mm-lesson-bar');
      var bn = el('nav');
      bn.setAttribute('aria-label', 'Module navigation');
      var index = foundationModules.map(function (x) { return x.id; }).indexOf(m.moduleId);
      function neighbor(i, label) {
        if (i < 0) {
          var back = el('a', 'volume-btn volume-btn-secondary', label);
          back.href = '/courses/foundations';
          return back;
        }
        if (i >= foundationModules.length) {
          var end = el('a', 'volume-btn volume-btn-secondary', label);
          end.href = '#completion-path';
          return end;
        }
        var target = foundationModules[i].id;
        if (target === '1.1') {
          var first = el('a', 'volume-btn volume-btn-secondary', label);
          first.href = '/courses/foundations/lesson-1';
          return first;
        }
        var b = button(label, 'volume-btn volume-btn-secondary');
        b.setAttribute('data-open-module', target);
        return b;
      }
      bn.appendChild(neighbor(index - 1, 'Previous'));
      addCompletion(bn, m.moduleId, true);
      bn.appendChild(neighbor(index + 1, 'Next'));
      bar.appendChild(bn);
      var msg = el('p', 'mm-completion-status');
      msg.setAttribute('data-completion-status', '');
      msg.setAttribute('role', 'status');
      msg.setAttribute('aria-live', 'polite');
      bar.appendChild(msg);
      reading.appendChild(bar);
      classroom.appendChild(reading);
      view.appendChild(classroom);
      view.classList.add('is-open');
      syncProgress();
      view.scrollIntoView({block:'start', behavior:'instant'});
      h.focus({preventScroll:true});
    }).catch(function () {
      if (request !== moduleRequest) return;
      view.textContent = 'This module is temporarily unavailable. Please try again.';
    });
  }

  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('[data-open-module]');
    if (!btn) return;
    openModule(btn.getAttribute('data-open-module'));
  });

  function loadAssessment() {
    var form = document.querySelector('[data-course-form="assessment"]');
    if (!form || form.getAttribute('data-loaded')) return;
    fetch(API + 'assessment?tier=foundations', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.ok || form.getAttribute('data-loaded')) return;
      form.setAttribute('data-loaded', 'true');
      form.classList.add('mm-assessment');
      var items = j.items || [];
      var cards = [];
      var current = 0;
      var counter = el('p', 'mm-test-counter');
      counter.setAttribute('aria-live', 'polite');
      var answered = el('p', 'mm-test-answered');
      var meter = el('div', 'mm-meter');
      meter.setAttribute('role', 'progressbar');
      meter.setAttribute('aria-label', 'Post-test questions answered');
      meter.setAttribute('aria-valuemin', '0');
      meter.setAttribute('aria-valuemax', String(items.length));
      var fill = el('span');
      meter.appendChild(fill);
      var head = el('div', 'mm-test-head');
      head.appendChild(counter); head.appendChild(answered); head.appendChild(meter);
      form.appendChild(head);

      items.forEach(function (item, idx) {
        var fs = document.createElement('fieldset'); fs.setAttribute('data-item', item.id);
        fs.className = 'mm-test-card';
        fs.tabIndex = -1;
        var lg = document.createElement('legend'); lg.textContent = (idx + 1) + '. ' + item.prompt; fs.appendChild(lg);
        item.options.forEach(function (o) {
          var lab = document.createElement('label'); lab.className = 'course-check';
          var inp = document.createElement('input'); inp.type = 'radio'; inp.name = 'item-' + item.id; inp.value = o.id;
          lab.appendChild(inp); lab.appendChild(document.createTextNode(' ' + o.text)); fs.appendChild(lab);
        });
        form.appendChild(fs);
        cards.push(fs);
      });

      var nav = el('div', 'mm-test-nav');
      var prev = button('Previous question', 'volume-btn volume-btn-secondary');
      var next = button('Next question', 'volume-btn volume-btn-secondary');
      nav.appendChild(prev); nav.appendChild(next);
      form.appendChild(nav);
      var picker = el('div', 'mm-test-picker');
      picker.setAttribute('role', 'group');
      picker.setAttribute('aria-label', 'Choose a post-test question');
      var picks = items.map(function (item, idx) {
        var b = button(String(idx + 1), '');
        b.addEventListener('click', function () { go(idx, true); });
        picker.appendChild(b);
        return b;
      });
      form.appendChild(picker);

      function update() {
        var count = 0;
        cards.forEach(function (card, idx) {
          var selected = !!card.querySelector('input:checked');
          if (selected) count++;
          picks[idx].classList.toggle('is-answered', selected);
          picks[idx].setAttribute('aria-label', 'Question ' + (idx + 1) + (selected ? ', answered' : ', unanswered'));
          if (idx === current) picks[idx].setAttribute('aria-current', 'step');
          else picks[idx].removeAttribute('aria-current');
        });
        counter.textContent = 'Question ' + (current + 1) + ' of ' + cards.length;
        answered.textContent = count + ' of ' + cards.length + ' answered';
        meter.setAttribute('aria-valuenow', String(count));
        fill.style.width = (cards.length ? count / cards.length * 100 : 0) + '%';
      }
      function go(idx, focus) {
        if (!cards.length) return;
        current = Math.max(0, Math.min(cards.length - 1, idx));
        cards.forEach(function (card, i) { card.hidden = i !== current; });
        prev.disabled = current === 0;
        next.disabled = current === cards.length - 1;
        submit.hidden = current !== cards.length - 1;
        update();
        if (focus) cards[current].focus({preventScroll:false});
      }
      prev.addEventListener('click', function () { go(current - 1, true); });
      next.addEventListener('click', function () { go(current + 1, true); });
      form.addEventListener('change', update);

      var submit = document.createElement('button'); submit.type = 'submit'; submit.className = 'volume-btn volume-btn-primary'; submit.textContent = 'Submit post-test'; form.appendChild(submit);
      var s = document.createElement('p'); s.className = 'course-form-status'; s.setAttribute('role', 'status'); form.appendChild(s);
      form.addEventListener('submit', function (ev) {
        var missing = -1;
        cards.forEach(function (card, i) { if (missing < 0 && !card.querySelector('input:checked')) missing = i; });
        if (missing >= 0) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          go(missing, true);
          status(form, 'Answer every question before submitting. Question ' + (missing + 1) + ' is unanswered.');
        }
      }, true);
      go(0, false);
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

  function initPortalModuleLink() {
    each('a[href="#portal-modules"]', function (a) {
      a.addEventListener('click', function (ev) {
        var target = document.querySelector(enrolled ? '#modules' : '[data-portal-guest] #guest-modules-h');
        if (target) {
          ev.preventDefault();
          target.scrollIntoView({block:'start'});
        }
      });
    });
  }

  function initPresentation() {
    initPortalModuleLink();
    each('.mm-lesson [data-curriculum]', function (li) {
      li.setAttribute('data-free', li.getAttribute('data-state') === 'free' ? 'true' : 'false');
    });
    each('.mm-self-option', function (btn) {
      btn.addEventListener('click', function () {
        var card = btn.closest('.mm-selfcheck-card');
        each('.mm-self-option', function (other) { other.setAttribute('aria-pressed', other === btn ? 'true' : 'false'); }, card);
      });
    });
    document.addEventListener('click', function (ev) {
      var drawer = ev.target.closest && ev.target.closest('.mm-drawer');
      if (drawer && ev.target.closest('a, button')) drawer.removeAttribute('open');
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      each('.mm-drawer[open]', function (d) {
        d.removeAttribute('open');
        d.querySelector('summary').focus();
      });
    });
    var progress = document.querySelector('[data-course-progress="foundations"]');
    if (progress && !document.querySelector('[data-portal]')) {
      fetch(API + 'progress', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (!j || !j.ok) return;
        enrolled = true;
        latestProgress = j.progress || {};
        completedModules = latestProgress.completedModules || [];
        syncProgress();
      }).catch(function () {});
    }
  }

  function init() { initPresentation(); refreshPortal(); initPreview(); initReview(); initVerifyFromUrl(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
