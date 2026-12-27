/* Tier 1 study tools. Public content is limited to Module 1.1. */
(function () {
  'use strict';
  var STORAGE = 'mm-foundations-review-v1';
  var memory = {};
  var storageOK = true;
  var freePromise = null;
  var mermaidPromise = null;
  var renderChain = Promise.resolve();
  var serial = 0;
  var script = document.currentScript;
  var assets = script ? JSON.parse(script.getAttribute('data-assets') || '{}') : {};
  var modules = ['1.1', '1.2', '1.3', '1.4', '1.5'];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function btn(text, cls) {
    var b = el('button', cls || 'volume-btn volume-btn-secondary', text);
    b.type = 'button';
    return b;
  }
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = function () { s.remove(); reject(new Error('Unable to load study tools.')); };
      document.head.appendChild(s);
    });
  }
  function getJSON(url) {
    return fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) { var e = new Error(j.message || 'Study material is unavailable.'); e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function freeStudy() {
    if (!freePromise) freePromise = getJSON(assets.free).catch(function (e) { freePromise = null; throw e; });
    return freePromise;
  }
  function mermaidLib() {
    if (!mermaidPromise) {
      mermaidPromise = (window.mermaid ? Promise.resolve() : loadScript(assets.mermaid)).then(function () {
        return window.mermaid;
      }).catch(function (e) { mermaidPromise = null; throw e; });
    }
    return mermaidPromise;
  }

  function mountPrompt(root, p, index, total) {
    root.textContent = '';
    root.className = 'mm-recall';
    root.setAttribute('aria-label', 'Recall prompt ' + (index + 1) + ' of ' + total);
    var head = el('div', 'mm-recall-head');
    head.appendChild(el('p', 'mm-study-kicker', 'Pause and recall'));
    head.appendChild(el('span', 'mm-recall-count', (index + 1) + ' of ' + total));
    root.appendChild(head);
    var qid = 'recall-' + p.id + '-' + (++serial);
    var q = el('p', 'mm-recall-question', p.question);
    q.id = qid;
    root.appendChild(q);
    var note = el('textarea', 'mm-recall-note');
    note.rows = 2;
    note.placeholder = 'Think of your answer, or write a short note\u00a0here';
    note.setAttribute('aria-label', 'Your recollection (optional)');
    note.setAttribute('aria-describedby', qid);
    root.appendChild(note);

    var answer = el('div', 'mm-recall-answer');
    answer.id = qid + '-feedback';
    answer.hidden = true;
    answer.appendChild(el('p', 'mm-study-kicker', 'From the lesson: ' + p.section));
    answer.appendChild(el('p', 'mm-recall-solution', p.back));
    var feedback = el('p', 'mm-recall-feedback', 'Compare this with what you recalled.');
    feedback.setAttribute('role', 'status');
    answer.appendChild(feedback);
    var choices = el('div', 'mm-recall-choices');
    [['I recalled this', 'Good recall. You can continue to the next section, or review this module in your Review Deck.'],
     ['I need more practice', 'Reread the section above, then practice this module in your Review Deck.']].forEach(function (pair) {
      var c = btn(pair[0], 'mm-recall-choice');
      c.setAttribute('aria-pressed', 'false');
      c.addEventListener('click', function () {
        Array.prototype.forEach.call(choices.children, function (x) { x.setAttribute('aria-pressed', String(x === c)); });
        feedback.textContent = pair[1];
      });
      choices.appendChild(c);
    });
    answer.appendChild(choices);

    var actions = el('div', 'mm-recall-actions');
    var toggle = btn('Reveal answer', 'volume-btn volume-btn-primary');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', answer.id);
    toggle.addEventListener('click', function () {
      var open = answer.hidden;
      answer.hidden = !open;
      toggle.textContent = open ? 'Hide answer' : 'Reveal answer';
      toggle.setAttribute('aria-expanded', String(open));
      root.classList.toggle('is-revealed', open);
    });
    actions.appendChild(toggle);
    actions.appendChild(el('span', 'mm-study-hint', 'Ungraded practice'));
    root.appendChild(answer);
    root.appendChild(actions);
  }

  function cleanLabel(s) {
    return String(s).replace(/["<>#]/g, function (c) {
      return {'"':'#quot;','<':'#lt;','>':'#gt;','#':'#35;'}[c];
    });
  }
  /* Layout-only typography. The approved words and source data remain unchanged. */
  var measureContext = null;
  function measureText(text, size, weight) {
    if (!measureContext) measureContext = document.createElement('canvas').getContext('2d');
    if (!measureContext) return String(text).length * size * 0.6;
    measureContext.font = weight + ' ' + size + 'px Manrope, Arial, sans-serif';
    return measureContext.measureText(text).width;
  }

  function diagramLines(text, limit, size, weight) {
    var words = String(text).trim().split(/\s+/);
    if (words.length <= 1 || measureText(words.join(' '), size, weight) <= limit) return [words.join(' ')];
    var best = null;
    for (var count = 2; count <= words.length; count++) {
      var candidate = null;
      (function search(start, remaining, chosen) {
        if (remaining === 1) {
          var tail = words.slice(start);
          if (tail.length < 2) return;
          var all = chosen.concat([tail.join(' ')]);
          var widths = all.map(function (line) { return measureText(line, size, weight); });
          var max = Math.max.apply(null, widths);
          var penalty = 0;
          all.forEach(function (line, i) {
            if (line.split(' ').length < 2) penalty += 10000;
            if (i < all.length - 1 && /\b(a|an|the|and|of|in|to|by|with)$/i.test(line)) penalty += 150;
          });
          var score = max + penalty;
          if (!candidate || score < candidate.score) candidate = { lines: all, max: max, score: score };
          return;
        }
        for (var end = start + 1; end <= words.length - remaining + 1; end++) {
          search(end, remaining - 1, chosen.concat([words.slice(start, end).join(' ')]));
        }
      })(0, count, []);
      if (candidate) {
        best = candidate;
        if (candidate.max <= limit) break;
      }
    }
    return best ? best.lines : [words.join(' ')];
  }

  function diagramText(text) {
    return cleanLabel(text).replace(/([\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, '$1-\u2060');
  }

  function topologicalOrder(d) {
    var order = [];
    var remaining = d.nodes.map(function (n) { return n.id; });
    while (remaining.length) {
      var index = remaining.findIndex(function (id) {
        return !d.edges.some(function (e) { return e.to === id && remaining.indexOf(e.from) !== -1; });
      });
      if (index < 0) index = 0;
      order.push(remaining.splice(index, 1)[0]);
    }
    return order;
  }

  function isBranched(d) {
    var outgoing = {};
    return d.nodes.some(function (n) {
      outgoing[n.id] = d.edges.filter(function (e) { return e.from === n.id; }).length;
      return outgoing[n.id] > 1;
    }) || d.nodes.filter(function (n) {
      return !d.edges.some(function (e) { return e.to === n.id; });
    }).length > 1;
  }

  // On narrow screens, place branched diagrams in one readable column.
  // Connections that skip a node run along the outside rails.
  function layoutMobile(svg, d) {
    var order = topologicalOrder(d);
    var nodes = {};
    Array.prototype.forEach.call(svg.querySelectorAll('g.node'), function (g) {
      var id = g.getAttribute('data-id');
      if (!id) {
        var match = /flowchart-([A-Z])-/.exec(g.id || '');
        id = match && match[1];
      }
      var rect = g.querySelector('rect');
      if (id && rect) nodes[id] = { g: g, rect: rect };
    });
    if (order.some(function (id) { return !nodes[id]; })) return;

    var edges = d.edges.map(function (e, i) {
      var key = 'L_' + e.from + '_' + e.to + '_0';
      var pathGroup = null, labelGroup = null;
      Array.prototype.forEach.call(svg.querySelectorAll('g.edgePaths > g.edge'), function (g) {
        if (g.getAttribute('data-id') === key) pathGroup = g;
      });
      Array.prototype.forEach.call(svg.querySelectorAll('g.edgeLabels > g.edgeLabel'), function (g) {
        if (g.getAttribute('data-id') === key) labelGroup = g;
      });
      return { e: e, i: i, from: order.indexOf(e.from), to: order.indexOf(e.to), path: pathGroup, label: labelGroup };
    });
    if (edges.some(function (e) { return !e.path || e.from < 0 || e.to <= e.from; })) return;

    var width = 340;
    var center = width / 2;
    var leftRail = 8;
    var rightRail = width - 8;
    var maxNode = width - 48;

    // Give the stacked nodes a consistent width without changing their text.
    order.forEach(function (id) {
      var n = nodes[id];
      var r = n.rect;
      var w = Math.max(Number(r.getAttribute('width')), maxNode);
      r.setAttribute('width', w);
      r.setAttribute('x', -w / 2);
      n.w = w;
      n.h = Number(r.getAttribute('height'));
    });

    edges.forEach(function (e) {
      if (e.to === e.from + 1) { e.side = 0; return; }
      function conflicts(side) {
        return edges.filter(function (o) {
          return o.side === side && o.from <= e.to && e.from <= o.to;
        }).length;
      }
      e.side = conflicts(1) <= conflicts(-1) ? 1 : -1;
    });

    var y = 6;
    order.forEach(function (id, i) {
      var n = nodes[id];
      n.x = center;
      n.y = y + n.h / 2;
      n.top = y;
      n.bottom = y + n.h;
      n.g.setAttribute('transform', 'translate(' + n.x + ',' + n.y + ')');
      y = n.bottom;
      if (i < order.length - 1) {
        var adjacent = edges.filter(function (e) { return e.from === i && e.to === i + 1; })[0];
        var departing = edges.some(function (e) { return e.side && e.from === i && e.e.label; });
        y += adjacent && adjacent.e.label ? 62 : (departing ? 72 : 34);
      }
    });
    var height = y + 6;

    function moveLabel(e, x, cy) {
      if (!e.label) return;
      var rect = e.label.querySelector('rect');
      var text = e.label.querySelector('text');
      if (!rect || !text) return;
      var w = Number(rect.getAttribute('width'));
      var h = Number(rect.getAttribute('height'));
      var oldX = Number(rect.getAttribute('x'));
      var oldY = Number(rect.getAttribute('y'));
      var dx = x - w / 2 - oldX;
      var dy = cy - h / 2 - oldY;
      rect.setAttribute('x', oldX + dx);
      rect.setAttribute('y', oldY + dy);
      text.setAttribute('x', Number(text.getAttribute('x')) + dx);
      text.setAttribute('y', Number(text.getAttribute('y')) + dy);
    }

    edges.forEach(function (e) {
      var from = nodes[e.e.from], to = nodes[e.e.to];
      var dpath, marker;
      if (!e.side) {
        var x = center;
        var labeledSkip = edges.filter(function (o) { return o.side && o.from === e.from && o.e.label; })[0];
        var anySkip = edges.filter(function (o) { return o.side && o.from === e.from; })[0];
        if (labeledSkip) x = center - labeledSkip.side * 85;
        else if (anySkip && e.e.label) x = center - anySkip.side * 30;
        dpath = 'M' + x + ',' + from.bottom + 'L' + x + ',' + (to.top - 7);
        marker = 'M' + x + ',' + to.top + 'L' + (x - 4) + ',' + (to.top - 8) + 'L' + (x + 4) + ',' + (to.top - 8) + 'Z';
        moveLabel(e, x, (from.bottom + to.top) / 2);
      } else {
        var side = e.side;
        var rail = side > 0 ? rightRail : leftRail;
        var startX = center + side * (from.w / 2 - 28);
        var outY = from.bottom + 14;
        if (e.e.label) {
          var lr = e.label && e.label.querySelector('rect');
          var lw = lr ? Number(lr.getAttribute('width')) : 80;
          startX = side > 0 ? center + from.w / 2 - lw / 2 : center - from.w / 2 + lw / 2;
          moveLabel(e, startX, from.bottom + 28);
          outY = from.bottom + 52;
        }
        var sameSide = edges.filter(function (o) { return o.side === side && o.to === e.to; });
        var entryIndex = sameSide.indexOf(e);
        var entryY = to.y + (entryIndex - (sameSide.length - 1) / 2) * 18;
        var entryX = to.x + side * to.w / 2;
        dpath = 'M' + startX + ',' + from.bottom +
          'L' + startX + ',' + outY +
          'L' + rail + ',' + outY +
          'L' + rail + ',' + entryY +
          'L' + (entryX + side * 7) + ',' + entryY;
        marker = 'M' + entryX + ',' + entryY + 'L' + (entryX + side * 8) + ',' + (entryY - 4) + 'L' + (entryX + side * 8) + ',' + (entryY + 4) + 'Z';
      }
      var paths = e.path.querySelectorAll('path');
      if (paths[0]) paths[0].setAttribute('d', dpath);
      if (paths[1]) paths[1].setAttribute('d', marker);
    });
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  }

  function definition(d, mobile) {
    var lines = ['flowchart ' + (mobile && d.mobileDirection ? d.mobileDirection : 'TB')];
    d.nodes.forEach(function (n) {
      var limit = mobile ? 250 : 300;
      var titleLines = diagramLines(n.label, limit, mobile ? 17 : 16, 700);
      var subtitleLines = diagramLines(n.subtitle, limit, mobile ? 15 : 14, 400);
      var label = titleLines.concat(subtitleLines).map(diagramText).join('<br/>');
      lines.push('  ' + n.id + '("' + label + '")');
    });
    if (mobile && d.mobileOrder) {
      d.mobileOrder.forEach(function (pair) { lines.push('  ' + pair[0] + ' ~~~ ' + pair[1]); });
    }
    d.edges.forEach(function (e) {
      lines.push('  ' + e.from + ' -->' + (e.label ? '|"' + diagramText(e.label) + '"|' : '') + ' ' + e.to);
    });
    lines.push('  classDef patina fill:#eaf1ed,stroke:#245b4e,color:#192b29,stroke-width:1.5px;');
    lines.push('  classDef copper fill:#f4ebe5,stroke:#934b2d,color:#192b29,stroke-width:1.5px;');
    lines.push('  classDef dark fill:#09262b,stroke:#09262b,color:#ffffff,stroke-width:1.5px;');
    ['patina','copper','dark'].forEach(function (tone) {
      var ids = d.nodes.filter(function (n) { return n.tone === tone; }).map(function (n) { return n.id; });
      if (ids.length) lines.push('  class ' + ids.join(',') + ' ' + tone + ';');
    });
    return lines.join('\n');
  }

  function mountDiagram(root, d, mid) {
    root.textContent = '';
    root.className = 'mm-mechanism';
    root.id = 'mechanism-' + mid.replace('.', '-');
    var head = el('div', 'mm-mechanism-head');
    head.appendChild(el('p', 'mm-study-kicker', 'Module ' + mid + ', mechanism diagram'));
    head.appendChild(el(mid === '1.1' ? 'h2' : 'h4', 'mm-mechanism-title', d.title));
    head.appendChild(el('p', 'mm-mechanism-intro', 'Select any part of the diagram to read its explanation.'));
    root.appendChild(head);
    var canvas = el('div', 'mm-mechanism-canvas');
    canvas.appendChild(el('p', 'mm-study-hint', 'Loading diagram...'));
    root.appendChild(canvas);
    var detail = el('div', 'mm-mechanism-detail');
    detail.setAttribute('aria-live', 'polite');
    var dt = el('p', 'mm-mechanism-detail-title');
    var dp = el('p', 'mm-mechanism-detail-text');
    detail.appendChild(dt);
    detail.appendChild(dp);
    root.appendChild(detail);
    var cap = el('p', 'mm-mechanism-caption', d.caption);
    root.appendChild(cap);
    var selected = d.nodes[0].id;

    function select(id) {
      selected = id;
      var n = d.nodes.filter(function (x) { return x.id === id; })[0];
      dt.textContent = n.label;
      dp.textContent = n.detail;
      keepTogether(dt);
      keepTogether(dp);
      Array.prototype.forEach.call(root.querySelectorAll('[data-study-node]'), function (g) {
        var on = g.getAttribute('data-study-node') === id;
        g.classList.toggle('is-selected', on);
        g.setAttribute('aria-pressed', String(on));
      });
    }
    select(selected);

    var lastMode = null;
    function draw() {
      var mobile = window.matchMedia('(max-width: 640px)').matches;
      if (lastMode === mobile) return;
      lastMode = mobile;
      renderChain = renderChain.catch(function () {}).then(function () {
        return mermaidLib();
      }).then(function (m) {
        var fonts = document.fonts && document.fonts.load ? document.fonts.load('600 16px Manrope').catch(function () {}) : Promise.resolve();
        return fonts.then(function () {
          m.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: 'base',
            fontFamily: 'Manrope',
            themeVariables: {
              fontFamily: 'Manrope',
              fontSize: mobile ? '17px' : '16px',
              primaryColor: '#eaf1ed',
              primaryTextColor: '#192b29',
              primaryBorderColor: '#245b4e',
              secondaryColor: '#f4ebe5',
              tertiaryColor: '#ffffff',
              lineColor: '#245b4e',
              textColor: '#192b29',
              edgeLabelBackground: '#ffffff',
              background: '#ffffff'
            },
            flowchart: { curve: 'basis', nodeSpacing: mobile ? 14 : 36, rankSpacing: mobile ? 28 : 44, padding: mobile ? 10 : 16, wrappingWidth: mobile ? 340 : 420, minNodeWidth: mobile ? 180 : 170 }
          });
          return m.render('mm-diagram-' + (++serial), definition(d, mobile));
        });
      }).then(function (result) {
        canvas.innerHTML = result.svg;
        var svg = canvas.querySelector('svg');
        if (!svg) throw new Error('Diagram unavailable');
        svg.removeAttribute('role');
        svg.setAttribute('role', 'group');
        svg.setAttribute('aria-label', d.title);
        if (mobile && isBranched(d)) layoutMobile(svg, d);
        svg.style.removeProperty('max-width');
        var vb = svg.viewBox.baseVal;
        if (vb && vb.width) svg.style.maxWidth = Math.round(vb.width * (mobile ? 1.15 : 1.12)) + 'px';
        Array.prototype.forEach.call(svg.querySelectorAll('g.node'), function (g) {
          var id = g.getAttribute('data-id');
          if (!id) {
            var match = /flowchart-([A-Z])-/.exec(g.id || '');
            id = match && match[1];
          }
          var n = d.nodes.filter(function (x) { return x.id === id; })[0];
          if (!n) return;
          g.setAttribute('data-study-node', id);
          g.setAttribute('role', 'button');
          g.setAttribute('tabindex', '0');
          g.setAttribute('aria-label', n.label + ': ' + n.subtitle);
          var shape = g.querySelector('rect');
          if (shape) { shape.setAttribute('rx', '8'); shape.setAttribute('ry', '8'); }
          var spans = g.querySelectorAll('text tspan');
          if (spans.length) {
            // Emphasize the node title while keeping the subtitle descriptive.
            var titleLength = String(n.label).replace(/\s+/g, '').length;
            var consumed = 0;
            Array.prototype.forEach.call(spans, function (sp) {
              if (consumed < titleLength) {
                sp.setAttribute('font-weight', '700');
                consumed += (sp.textContent || '').replace(/[\s\u2060]/g, '').length;
              } else {
                sp.setAttribute('font-size', mobile ? '15' : '14');
              }
            });
          }
          g.addEventListener('click', function () { select(id); });
          g.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(id); }
          });
        });
        select(selected);
      }).catch(function () {
        canvas.textContent = '';
        canvas.appendChild(el('p', 'mm-study-hint', 'The diagram could not be displayed. Select a topic below to read its explanation.'));
        var fallback = el('div', 'mm-mechanism-fallback');
        d.nodes.forEach(function (n) {
          var b = btn(n.label, 'volume-btn volume-btn-secondary');
          b.setAttribute('data-study-node', n.id);
          b.addEventListener('click', function () { select(n.id); });
          fallback.appendChild(b);
        });
        canvas.appendChild(fallback);
        select(selected);
      });
    }
    var started = false;
    function start() {
      if (started) return;
      started = true;
      draw();
    }
    if ('IntersectionObserver' in window) {
      var observer = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { observer.disconnect(); start(); }
      }, { rootMargin: '600px 0px' });
      observer.observe(root);
    } else start();
    var mq = window.matchMedia('(max-width: 640px)');
    function changed() {
      if (!root.isConnected) { mq.removeEventListener('change', changed); return; }
      if (started) draw();
    }
    mq.addEventListener('change', changed);
  }

  function mountPaid(reading, m) {
    if (!m || !m.study || m.tierId !== 'foundations') return;
    var study = m.study;
    var sections = Array.prototype.slice.call(reading.querySelectorAll(':scope > section[data-study-section]'));
    (study.prompts || []).forEach(function (p, i) {
      var sec = sections[p.after];
      if (!sec || p.after >= sections.length - 1) return;
      var box = el('aside', 'mm-recall');
      sec.insertAdjacentElement('afterend', box);
      mountPrompt(box, p, i, study.prompts.length);
    });
    if (study.diagram) {
      var fig = el('figure', 'mm-mechanism');
      var take = reading.querySelector(':scope > .mm-takeaways');
      if (take) take.insertAdjacentElement('beforebegin', fig); else reading.appendChild(fig);
      mountDiagram(fig, study.diagram, m.moduleId);
      var link = el('p', 'mm-study-link');
      var a = el('a', '', 'Review Module ' + m.moduleId + ' flashcards');
      a.href = '/courses/portal#review-deck-' + m.moduleId.replace('.', '-');
      link.appendChild(a);
      fig.insertAdjacentElement('afterend', link);
    }
  }

  function readState() {
    try {
      var raw = window.localStorage.getItem(STORAGE);
      if (!raw) return storageOK ? {} : memory;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      memory = parsed;
      return parsed;
    } catch (e) {
      storageOK = false;
      return memory;
    }
  }
  function saveCard(id, card) {
    var state = readState();
    state[id] = card;
    memory = state;
    try { window.localStorage.setItem(STORAGE, JSON.stringify(state)); storageOK = true; }
    catch (e) { storageOK = false; }
  }
  function revive(F, value, now) {
    if (!value || typeof value !== 'object') return F.createEmptyCard(now);
    var due = new Date(value.due);
    if (isNaN(due.getTime())) return F.createEmptyCard(now);
    var c = Object.assign({}, value);
    c.due = due;
    if (value.last_review) {
      var last = new Date(value.last_review);
      if (isNaN(last.getTime())) delete c.last_review; else c.last_review = last;
    } else delete c.last_review;
    return c;
  }
  function interval(ms) {
    var min = Math.max(1, Math.round(ms / 60000));
    if (min < 60) return min + (min === 1 ? ' minute' : ' minutes');
    var hours = Math.round(min / 60);
    if (hours < 24) return hours + (hours === 1 ? ' hour' : ' hours');
    var days = Math.round(hours / 24);
    if (days < 30) return days + (days === 1 ? ' day' : ' days');
    var months = Math.round(days / 30);
    if (months < 12) return months + (months === 1 ? ' month' : ' months');
    var years = Math.round(days / 365);
    return years + (years === 1 ? ' year' : ' years');
  }

  function initDeck() {
    var root = document.querySelector('[data-review-deck]');
    if (!root) return;
    var tabs = root.querySelector('[data-deck-tabs]');
    var body = root.querySelector('[data-deck-body]');
    var decks = {};
    var locked = {};
    var failed = {};
    var selected = '1.1';
    var current = null;
    var revealed = false;
    var extra = false;
    var F = null;
    var scheduler = null;
    var loadSerial = 0;
    var announcement = '';
    var lastId = null;

    function initialSelection() {
      var match = /^#review-deck-1-([1-5])$/.exec(location.hash);
      if (match) selected = '1.' + match[1];
      return !!match;
    }
    initialSelection();

    function cardsFor() {
      if (selected === 'all') {
        return modules.reduce(function (all, id) { return all.concat(decks[id] ? decks[id].cards.map(function (c) { return Object.assign({moduleId:id}, c); }) : []); }, []);
      }
      return decks[selected] ? decks[selected].cards.map(function (c) { return Object.assign({moduleId:selected}, c); }) : [];
    }
    function isDue(c, state, now) {
      var s = state[c.id];
      return !s || !s.due || isNaN(new Date(s.due).getTime()) || new Date(s.due).getTime() <= now.getTime();
    }
    function pick(state) {
      var now = new Date();
      var cards = cardsFor();
      var due = cards.filter(function (c) { return isDue(c, state, now); });
      due.sort(function (a, b) {
        var sa = state[a.id], sb = state[b.id];
        if (a.id === lastId && due.length > 1) return 1;
        if (b.id === lastId && due.length > 1) return -1;
        if (sa && sb) return new Date(sa.due) - new Date(sb.due);
        if (sa) return -1;
        if (sb) return 1;
        return 0;
      });
      if (due.length) return due[0];
      if (extra && cards.length) {
        return cards.slice().sort(function (a, b) {
          if (a.id === lastId && cards.length > 1) return 1;
          if (b.id === lastId && cards.length > 1) return -1;
          return new Date(state[a.id].due) - new Date(state[b.id].due);
        })[0];
      }
      return null;
    }

    function drawTabs() {
      tabs.textContent = '';
      var state = readState();
      var now = new Date();
      var ids = modules.slice();
      if (Object.keys(decks).length > 1) ids.unshift('all');
      ids.forEach(function (id) {
        var b = btn('', 'mm-deck-tab');
        b.setAttribute('aria-pressed', String(selected === id));
        b.appendChild(el('span', 'mm-deck-tab-title', id === 'all' ? 'All available' : 'Module ' + id));
        var sub;
        if (decks[id]) {
          var n = decks[id].cards.filter(function (c) { return isDue(c, state, now); }).length;
          sub = n + ' to review';
        } else if (id === 'all') {
          sub = Object.keys(decks).length + ' modules';
        } else if (locked[id]) sub = 'Locked';
        else if (failed[id]) sub = 'Unavailable';
        else sub = 'Loading';
        b.appendChild(el('span', 'mm-deck-tab-sub', sub));
        b.addEventListener('click', function () {
          selected = id; current = null; revealed = false; extra = false; announcement = ''; lastId = null;
          draw();
          var active = tabs.querySelector('[aria-pressed="true"]');
          if (active) active.focus({preventScroll:true});
        });
        tabs.appendChild(b);
      });
    }

    function draw(focus) {
      drawTabs();
      body.textContent = '';
      if (!F) {
        body.appendChild(el('p', '', 'The Review Deck could not be loaded. Please refresh the page to try again.'));
        return;
      }
      if (selected !== 'all' && !decks[selected]) {
        var lockedBox = el('div', 'mm-deck-empty');
        lockedBox.appendChild(el('p', 'mm-study-kicker', 'Module ' + selected));
        lockedBox.appendChild(el('h3', '', locked[selected] ? 'This deck is for enrolled learners' : 'This deck is not available yet'));
        lockedBox.appendChild(el('p', '', locked[selected] ? 'Open your course access or use your review access code to study Modules 1.2 through 1.5. Module 1.1 remains free to review.' : 'Please try again later. You can still review any of the other available decks.'));
        var actions = el('div', 'mm-deck-empty-actions');
        if (locked[selected]) {
          var a = el('a', 'volume-btn volume-btn-primary', 'Open course access');
          a.href = '#access';
          actions.appendChild(a);
        }
        var back = btn('Review free Module 1.1', 'volume-btn volume-btn-secondary');
        back.addEventListener('click', function () { selected = '1.1'; current = null; revealed = false; draw(true); });
        actions.appendChild(back);
        lockedBox.appendChild(actions);
        body.appendChild(lockedBox);
        return;
      }

      var state = readState();
      var cards = cardsFor();
      var now = new Date();
      var dueCount = cards.filter(function (c) { return isDue(c, state, now); }).length;
      var newCount = cards.filter(function (c) { return !state[c.id]; }).length;
      var scheduled = cards.length - dueCount;

      var layout = el('div', 'mm-deck-layout');
      var side = el('aside', 'mm-deck-summary');
      side.appendChild(el('p', 'mm-study-kicker', selected === 'all' ? 'Tier 1' : 'Module ' + selected));
      side.appendChild(el('h3', '', selected === 'all' ? 'All available flashcards' : decks[selected].title));
      var stats = el('dl', 'mm-deck-stats');
      [[dueCount - newCount, 'Due for review'], [newCount, 'New cards'], [scheduled, 'Scheduled later']].forEach(function (s) {
        var row = el('div');
        row.appendChild(el('dt', '', s[1]));
        row.appendChild(el('dd', '', s[0]));
        stats.appendChild(row);
      });
      side.appendChild(stats);
      side.appendChild(el('p', 'mm-deck-storage', storageOK ? 'Your review schedule is saved in this browser.' : 'This browser is not saving your review schedule. Progress will last until you leave this page.'));
      var lesson = el('a', 'mm-deck-lesson', selected === 'all' ? 'Read free Lesson 1' : 'Read Module ' + selected);
      if (selected === '1.1' || selected === 'all') lesson.href = '/courses/foundations/lesson-1';
      else lesson.href = '/courses/portal#open-module-' + selected.replace('.', '-');
      side.appendChild(lesson);
      layout.appendChild(side);

      var card = el('div', 'mm-flashcard');
      if (!current || !cards.some(function (c) { return c.id === current.id; })) current = pick(state);
      if (!current) {
        card.classList.add('mm-flashcard-done');
        card.appendChild(el('p', 'mm-study-kicker', 'Review complete'));
        var doneTitle = el('h3', 'mm-flashcard-question', 'You are caught up for now');
        doneTitle.tabIndex = -1;
        card.appendChild(doneTitle);
        var next = cards.map(function (c) { return new Date(state[c.id] && state[c.id].due).getTime(); }).filter(function (t) { return !isNaN(t); }).sort(function (a,b) { return a-b; })[0];
        card.appendChild(el('p', '', next ? 'Your next card is scheduled in ' + interval(next - now.getTime()) + '.' : 'There are no cards to review in this deck.'));
        if (cards.length) {
          var more = btn('Continue practicing', 'volume-btn volume-btn-secondary');
          more.addEventListener('click', function () { extra = true; current = pick(readState()); revealed = false; draw(true); });
          card.appendChild(more);
        }
      } else {
        var top = el('div', 'mm-flashcard-top');
        top.appendChild(el('p', 'mm-study-kicker', 'Module ' + current.moduleId));
        top.appendChild(el('span', 'mm-flashcard-section', current.section));
        card.appendChild(top);
        var question = el('h3', 'mm-flashcard-question', current.front);
        question.tabIndex = -1;
        card.appendChild(question);
        if (!revealed) {
          card.appendChild(el('p', 'mm-flashcard-hint', 'Recall the answer before you reveal it.'));
          var reveal = btn('Reveal answer', 'volume-btn volume-btn-primary mm-flashcard-reveal');
          reveal.addEventListener('click', function () { revealed = true; draw(true); });
          card.appendChild(reveal);
        } else {
          var answer = el('div', 'mm-flashcard-answer');
          answer.appendChild(el('p', 'mm-study-kicker', 'Answer'));
          answer.appendChild(el('p', '', current.back));
          card.appendChild(answer);
          card.appendChild(el('p', 'mm-flashcard-rate-label', 'How well did you recall it?'));
          var ratings = el('div', 'mm-ratings');
          ratings.setAttribute('role', 'group');
          ratings.setAttribute('aria-label', 'Rate your recall');
          var saved = revive(F, state[current.id], now);
          var preview = scheduler.repeat(saved, now);
          [['Again',1],['Hard',2],['Good',3],['Easy',4]].forEach(function (r) {
            var b = btn('', 'mm-rating mm-rating-' + r[0].toLowerCase());
            b.appendChild(el('span', 'mm-rating-name', r[0]));
            b.appendChild(el('span', 'mm-rating-time', interval(new Date(preview[r[1]].card.due) - now)));
            b.addEventListener('click', function () {
              var time = new Date();
              var latest = readState();
              var result = scheduler.next(revive(F, latest[current.id], time), time, r[1]);
              saveCard(current.id, result.card);
              lastId = current.id;
              announcement = r[0] + '. Next review in ' + interval(new Date(result.card.due) - time) + '.';
              revealed = false;
              current = pick(readState());
              draw(true);
            });
            ratings.appendChild(b);
          });
          card.appendChild(ratings);
        }
      }
      layout.appendChild(card);
      body.appendChild(layout);
      var live = el('p', 'mm-deck-live', announcement);
      live.setAttribute('role', 'status');
      body.appendChild(live);
      if (focus) {
        var target = revealed ? card.querySelector('.mm-flashcard-answer') : card.querySelector('.mm-flashcard-question');
        if (target) { target.tabIndex = -1; target.focus({preventScroll:true}); }
      }
    }

    function load(preserve) {
      var request = ++loadSerial;
      var fsrsReady = F ? Promise.resolve(F) : loadScript(assets.fsrs).then(function () { return window.MMFSRS; });
      return Promise.all([fsrsReady, freeStudy()]).then(function (results) {
        F = results[0];
        scheduler = F.fsrs(F.generatorParameters ? F.generatorParameters({enable_fuzz:false}) : undefined);
        var free = results[1];
        return fetch('/api/courses/progress', {credentials:'same-origin', cache:'no-store'}).then(function (r) {
          return r.ok ? r.json() : null;
        }).catch(function () { return null; }).then(function (progress) {
          var paid = modules.slice(1);
          if (!progress || !progress.ok) return {free:free, results:paid.map(function () { return {locked:true}; })};
          return Promise.all(paid.map(function (id) {
            return getJSON('/api/courses/study?tier=foundations&module=' + encodeURIComponent(id)).then(function (j) {
              return {study:j.study};
            }).catch(function (e) {
              return e.status === 401 || e.status === 403 ? {locked:true} : {failed:true};
            });
          })).then(function (r) { return {free:free, results:r}; });
        });
      }).then(function (data) {
        if (request !== loadSerial) return;
        decks = {'1.1':data.free}; locked = {}; failed = {};
        data.results.forEach(function (r, i) {
          var id = modules[i+1];
          if (r.study) decks[id] = r.study;
          else if (r.locked) locked[id] = true;
          else failed[id] = true;
        });
        if (!preserve) { current = null; revealed = false; }
        if (current && !decks[current.moduleId]) { current = null; revealed = false; }
        if (selected === 'all' && Object.keys(decks).length < 2) selected = '1.1';
        draw();
      }).catch(function () {
        if (request !== loadSerial) return;
        body.textContent = '';
        body.appendChild(el('p', '', 'The Review Deck could not be loaded. Please refresh the page to try again.'));
      });
    }

    var loaded = load(false);
    loaded.then(function () {
      if (/^#review-deck/.test(location.hash)) root.scrollIntoView({block:'start', behavior:'instant'});
    });
    document.addEventListener('mm:course-access', function () { load(true); });
    window.addEventListener('hashchange', function () {
      if (initialSelection()) {
        current = null; revealed = false; extra = false;
        if (F) draw();
        root.scrollIntoView({block:'start', behavior:'instant'});
      }
    });
    window.addEventListener('storage', function (ev) {
      if (ev.key === STORAGE && F) { current = null; revealed = false; draw(); }
    });
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) load(false); });
  }

  var typographyState = new WeakMap();
  var adaptiveLayout = new WeakMap();
  function keepTogether(block, force) {
    if (block.closest('svg, textarea, script, style, noscript')) return;
    // Only plain text blocks are adjusted; links and other nested markup stay intact.
    var children = Array.prototype.slice.call(block.childNodes);
    if (!children.length) return;
    var plain = children.every(function (c) {
      return c.nodeType === 3 || (c.nodeType === 1 && (c.classList.contains('mm-keep-together') || (c.tagName === 'BR' && c.classList.contains('mm-layout-break'))));
    });
    if (!plain) return;
    var text = block.textContent || '';
    if (!text.trim()) return;
    if (!force && typographyState.get(block) === text && block.querySelector('.mm-keep-together')) return;
    if (!force && adaptiveLayout.has(block)) {
      block.style.fontSize = adaptiveLayout.get(block).originalFont;
      adaptiveLayout.delete(block);
    }

    var matches = [];
    var re = /\S+/g, m;
    while ((m = re.exec(text))) matches.push({ start: m.index, end: m.index + m[0].length, value: m[0] });
    var ranges = [];
    if (matches.length >= 2) {
      ranges.push([matches[matches.length - 2].start, matches[matches.length - 1].end]);
    }
    matches.forEach(function (w, i) {
      if (matches.length >= 2 && i >= matches.length - 2) return;
      if (/[\p{L}\p{N}]-[\p{L}\p{N}]/u.test(w.value)) ranges.push([w.start, w.end]);
    });
    if (!ranges.length) return;
    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var fragment = document.createDocumentFragment();
    var pos = 0;
    ranges.forEach(function (r) {
      if (r[0] > pos) fragment.appendChild(document.createTextNode(text.slice(pos, r[0])));
      var span = document.createElement('span');
      span.className = 'mm-keep-together';
      span.textContent = text.slice(r[0], r[1]);
      fragment.appendChild(span);
      pos = r[1];
    });
    if (pos < text.length) fragment.appendChild(document.createTextNode(text.slice(pos)));
    block.replaceChildren(fragment);
    typographyState.set(block, text);
  }

  function renderedWordLines(block) {
    var lines = [];
    var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    var t;
    while ((t = walker.nextNode())) {
      var re = /\S+/g, m;
      while ((m = re.exec(t.textContent))) {
        var range = document.createRange();
        range.setStart(t, m.index);
        range.setEnd(t, m.index + m[0].length);
        var rects = Array.from(range.getClientRects()).filter(function (r) { return r.width > 0 && r.height > 0; });
        if (!rects.length) continue;
        var r = rects[0];
        var mid = (r.top + r.bottom) / 2;
        var last = lines[lines.length - 1];
        if (!last || Math.abs(mid - last.mid) > Math.max(4, r.height * 0.55)) {
          last = { mid: mid, words: [] };
          lines.push(last);
        }
        last.words.push({ text: m[0], width: r.width });
        if (rects.length > 1) last.words[last.words.length - 1].split = true;
      }
    }
    return lines;
  }

  function balanceBlock(block, force) {
    if (!block.isConnected || !block.getClientRects().length) return;
    var text = block.textContent || '';
    var words = text.trim().split(/\s+/);
    if (words.length < 2) return;
    var cs = getComputedStyle(block);
    if (cs.display === 'inline' || cs.display === 'none' || cs.display === 'contents') return;
    var available = block.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (available <= 0) return;
    var key = text + '|' + Math.round(available) + '|' + window.innerWidth;
    var previous = adaptiveLayout.get(block);
    if (!force && previous && previous.key === key && typographyState.get(block) === text &&
        (block.querySelector('.mm-keep-together'))) return;

    if (previous) {
      block.style.fontSize = previous.originalFont;
      adaptiveLayout.delete(block);
      keepTogether(block, true);
      cs = getComputedStyle(block);
    }

    var lines = renderedWordLines(block);
    var measured = [];
    lines.forEach(function (l) { measured = measured.concat(l.words); });
    if (measured.length !== words.length) return;

    var overflow = measured.some(function (w) { return w.width > available + 1 || w.split; });
    Array.prototype.forEach.call(block.querySelectorAll('.mm-keep-together'), function (sp) {
      if (sp.getBoundingClientRect().width > available + 1) overflow = true;
    });
    var lonely = lines.length > 1 && lines.some(function (l) { return l.words.length === 1; });
    var originalFont = block.style.fontSize;
    var state = { key: key, originalFont: originalFont };
    adaptiveLayout.set(block, state);
    if (!lonely && !overflow) return;

    var baseSize = parseFloat(cs.fontSize);
    if (!measureContext) measureContext = document.createElement('canvas').getContext('2d');
    var space = baseSize * 0.28;
    if (measureContext) {
      measureContext.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      space = measureContext.measureText(' ').width;
      if (cs.letterSpacing !== 'normal') space += parseFloat(cs.letterSpacing) || 0;
    }

    function solve(scale) {
      var n = words.length;
      var widths = measured.map(function (w) { return w.width * scale; });
      var limit = available - 2;
      var dp = new Array(n + 1).fill(null);
      dp[n] = { cost: 0, next: n };
      for (var i = n - 1; i >= 0; i--) {
        var w = 0;
        for (var j = i; j < n; j++) {
          w += widths[j] + (j > i ? space * scale : 0);
          if (w > limit) break;
          var count = j - i + 1;
          if (count < 2) continue;
          if (!dp[j + 1]) continue;
          var slack = (limit - w) / limit;
          var penalty = 0;
          if (j < n - 1 && /^(a|an|the|and|of|in|to|by|with|or)$/i.test(words[j])) penalty = 0.18;
          var cost = 2 + slack * slack + penalty + dp[j + 1].cost;
          if (!dp[i] || cost < dp[i].cost) dp[i] = { cost: cost, next: j + 1 };
        }
      }
      if (!dp[0]) return null;
      var result = [];
      for (var k = 0; k < n; k = dp[k].next) result.push([k, dp[k].next]);
      return result;
    }

    var solution = null;
    var chosen = 1;
    var scales = [1, 0.95, 0.9, 0.85, 0.8];
    for (var si = 0; si < scales.length; si++) {
      solution = solve(scales[si]);
      if (solution) { chosen = scales[si]; break; }
    }
    if (!solution) return;

    // Preserve the original whitespace while placing balanced line breaks.
    var tokens = [];
    var re = /\S+/g, m;
    while ((m = re.exec(text))) tokens.push({ start: m.index, end: m.index + m[0].length });
    var fragment = document.createDocumentFragment();
    var pos = 0;
    solution.forEach(function (line, li) {
      var start = tokens[line[0]].start;
      var end = tokens[line[1] - 1].end;
      if (start > pos) fragment.appendChild(document.createTextNode(text.slice(pos, start)));
      var span = document.createElement('span');
      span.className = 'mm-keep-together';
      span.textContent = text.slice(start, end);
      fragment.appendChild(span);
      pos = end;
      if (li < solution.length - 1) {
        var br = document.createElement('br');
        br.className = 'mm-layout-break';
        fragment.appendChild(br);
      }
    });
    if (pos < text.length) fragment.appendChild(document.createTextNode(text.slice(pos)));
    block.replaceChildren(fragment);
    if (chosen !== 1) block.style.fontSize = (baseSize * chosen).toFixed(2) + 'px';
  }

  var typographyBlocks = new Set();
  function applyTypography() {
    var selector = '.mm-recall, .mm-mechanism, [data-review-deck]';
    var blocks = new Set();
    Array.prototype.forEach.call(document.querySelectorAll(selector), function (root) {
      Array.prototype.forEach.call(root.querySelectorAll('p, h1, h2, h3, h4, h5, h6, dt, dd, li, figcaption, button, a, span'), function (e) {
        if (e.closest('svg') || e.classList.contains('mm-keep-together')) return;
        blocks.add(e);
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.mm-lesson h1, .mm-lesson h2, .mm-lesson h3, .mm-lesson h4, [data-module-view] h1, [data-module-view] h2, [data-module-view] h3, [data-module-view] h4, [data-module-view] h5, [data-module-view] h6'), function (e) {
      blocks.add(e);
    });
    blocks.forEach(function (block) { keepTogether(block); });
    typographyBlocks = blocks;
    scheduleBalance(false);
  }

  var balanceFrame = 0;
  var balanceForce = false;
  function scheduleBalance(force) {
    if (force) balanceForce = true;
    if (balanceFrame) return;
    balanceFrame = window.requestAnimationFrame(function () {
      balanceFrame = 0;
      var forced = balanceForce;
      balanceForce = false;
      typographyBlocks.forEach(function (block) {
        if (block.isConnected) balanceBlock(block, forced);
      });
    });
  }

  function watchTypography() {
    applyTypography();
    if (!window.MutationObserver) return;
    var pending = false;
    var observer = new MutationObserver(function () {
      if (pending) return;
      pending = true;
      Promise.resolve().then(function () {
        pending = false;
        observer.disconnect();
        applyTypography();
        observe();
      });
    });
    function observe() {
      observer.observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    }
    observe();
    window.addEventListener('resize', function () { scheduleBalance(true); });
    if (document.fonts) {
      document.fonts.ready.then(function () { scheduleBalance(true); });
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', function () { scheduleBalance(true); });
    }
  }

  window.MMStudy = { mountPaid: mountPaid };

  function init() {
    var freeRoot = document.querySelector('[data-free-study]');
    if (freeRoot) {
      freeStudy().then(function (s) {
        Array.prototype.forEach.call(document.querySelectorAll('[data-recall-index]'), function (box) {
          var i = Number(box.getAttribute('data-recall-index'));
          if (s.prompts[i]) mountPrompt(box, s.prompts[i], i, s.prompts.length);
        });
        var d = document.querySelector('[data-free-diagram]');
        if (d) mountDiagram(d, s.diagram, '1.1');
      }).catch(function () {});
    }
    initDeck();
    watchTypography();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
