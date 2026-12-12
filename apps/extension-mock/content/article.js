/* Scout UI mock: page scan on the advertorial (Board 3).
   Glass accordion banner with counts, tappable claim highlights with sources,
   a person check next to the "doctor", and a calm note under the countdown.
   Highlights are drawn in Scout's own layer over the text, so the page's DOM text is never rewritten. */
var Scout = (globalThis.Scout = globalThis.Scout || {});

(function (S) {
  if (S.article) return;

  var data, claims = [], layer, sel = null, panel = null, chip = null, banner;

  function blockOf(node) {
    var el = node.nodeType === 1 ? node : node.parentElement;
    return el.closest('p, li, blockquote, h1, h2, h3') || el;
  }

  /* ---------- highlights layer ---------- */
  function ensureLayer() {
    if (layer && layer.host.isConnected) return layer;
    layer = S.mount('highlights', 'position:absolute;top:0;left:0;width:0;height:0;overflow:visible;z-index:2147483000;display:block;pointer-events:none;');
    return layer;
  }
  function layout() {
    ensureLayer();
    var sx = window.scrollX, sy = window.scrollY;
    claims.forEach(function (c) {
      var range = c.range;
      if (!range || !range.startContainer.isConnected) { range = c.range = S.findRange(c.root, c.phrase); }
      var rects = range ? Array.prototype.filter.call(range.getClientRects(), function (r) { return r.width > 2 && r.height > 2; }) : [];
      // merge rects on the same line
      var lines = [];
      rects.forEach(function (r) {
        var l = lines.filter(function (x) { return Math.abs(x.top - r.top) < 4; })[0];
        if (l) { l.left = Math.min(l.left, r.left); l.right = Math.max(l.right, r.right); l.bottom = Math.max(l.bottom, r.bottom); }
        else lines.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
      });
      while (c.els.length < lines.length) {
        var first = c.els.length === 0;
        var b = S.el(first
          ? '<button type="button" class="hl ' + c.cls + '" aria-label="' + S.esc(c.label) + '" aria-expanded="false"></button>'
          : '<span class="hl ' + c.cls + '" aria-hidden="true"></span>');
        b.addEventListener('click', function () { pick(c, true); });
        layer.root.appendChild(b); c.els.push(b);
      }
      c.els.forEach(function (b, i) {
        var l = lines[i];
        if (!l) { b.style.display = 'none'; return; }
        b.style.display = '';
        b.style.left = (l.left + sx - 3) + 'px'; b.style.top = (l.top + sy) + 'px';
        b.style.width = (l.right - l.left + 6) + 'px'; b.style.height = (l.bottom - l.top) + 'px';
      });
    });
  }
  var queued = false;
  function relayout() { if (queued) return; queued = true; requestAnimationFrame(function () { queued = false; layout(); }); }

  /* ---------- selecting a claim ---------- */
  function setSel(c) {
    claims.forEach(function (x) {
      x.els.forEach(function (b) { b.classList.toggle('sel', !!(x === c || (c && c.person && x.person))); });
      if (x.els[0]) x.els[0].setAttribute('aria-expanded', x === c ? 'true' : 'false');
    });
    if (chip) chip.btn.setAttribute('aria-expanded', c && c.person ? 'true' : 'false');
  }
  function closePanel() {
    if (panel) { S.unmount(panel); panel = null; }
    sel = null; setSel(null); relayout();
  }
  function pick(c, fromPage) {
    if (sel === c && fromPage) { closePanel(); return; }
    if (panel) { S.unmount(panel); panel = null; }
    sel = c; setSel(c);
    var after = c.person ? document.querySelector('.doctor-box') : (c.after ? document.querySelector(c.after) : blockOf(c.range.startContainer));
    if (!after) return;
    panel = S.mount('panel', 'display:block;margin:12px 0 18px;position:relative;z-index:1;', after.parentNode, after.nextSibling);
    var html;
    if (c.person) {
      var p = data.person;
      html = '<div class="panel" role="region" aria-labelledby="scout-p-title">' +
        '<span class="eyebrow person" id="scout-p-title">' + S.icon('look', 16, 2.2) + 'Person check · ' + S.esc(p.name) + '</span>' +
        '<span class="txt">' + S.md(p.text) + '</span>' +
        '<span class="tags">' + p.checks.map(function (t) { return '<span class="tag">' + S.esc(t) + '</span>'; }).join('') + '</span>' +
        '<span class="foot">' + S.sourceChip(0, p.source, p.url).replace('class="chip"', 'class="chip plain"') + '<button type="button" class="x">Close</button></span></div>';
    } else {
      var v = S.VERDICT[c.verdict];
      html = '<div class="panel" role="region" aria-labelledby="scout-p-title">' +
        '<span class="eyebrow ' + c.verdict + '" id="scout-p-title">' + S.icon(v.icon, 16, 2.2) + v.word + ' · "' + S.esc(c.quote) + '"</span>' +
        '<span class="txt">' + S.md(c.text) + '</span>' +
        '<span class="foot">' + S.sourceChip(0, c.source, c.url).replace('class="chip"', 'class="chip plain"') + '<button type="button" class="x">Close</button></span></div>';
    }
    panel.root.appendChild(S.el(html));
    panel.root.querySelector('.x').addEventListener('click', function () {
      var back = c.els[0]; closePanel(); if (back) back.focus({ preventScroll: true });
    });
    relayout();
    return panel;
  }
  function pickFromBanner(c) {
    pick(c, false);
    var target = (c.els[0] && c.range) ? blockOf(c.range.startContainer) : null;
    if (c.person) target = document.querySelector('.doctor-box');
    if (target) target.scrollIntoView({ behavior: S.reduced() ? 'auto' : 'smooth', block: 'center' });
    setTimeout(function () { if (c.els[0]) c.els[0].focus({ preventScroll: true }); }, S.reduced() ? 50 : 500);
  }

  /* ---------- banner ---------- */
  function buildBanner(list0) {
    var counts = { contradicted: 0, unsupported: 0, misleading: 0 };
    list0.forEach(function (c) { counts[c.verdict]++; });
    var parts = [];
    if (counts.contradicted) parts.push('<b style="color:var(--scout-serious-text)">' + counts.contradicted + ' contradicted</b>');
    if (counts.unsupported) parts.push('<b style="color:var(--scout-serious-text)">' + counts.unsupported + ' not supported</b>');
    if (counts.misleading) parts.push('<b style="color:var(--scout-look-text)">' + counts.misleading + ' misleading</b>');
    var t = S.top();
    banner = S.el('<div class="banner" role="region" aria-label="Scout page check">' +
      '<button type="button" class="head" aria-expanded="false" aria-controls="scout-claims">' + S.ring(30) +
      '<span class="sum">Scout checked ' + list0.length + ' claims on this page: ' + parts.join(', ') + '</span>' +
      '<span class="cta">Show me</span>' + S.icon('chev', 18, 2.2, ' class="chev" style="color:var(--scout-ink-soft)"') + '</button></div>');
    t.root.appendChild(banner);
    var head = banner.querySelector('.head');
    head.addEventListener('click', function () {
      var open = !banner.classList.contains('open');
      banner.classList.toggle('open', open);
      head.setAttribute('aria-expanded', String(open));
      banner.querySelector('.cta').textContent = open ? 'Hide' : 'Show me';
      var list = banner.querySelector('.list');
      if (list) list.remove();
      if (!open) return;
      list = S.el('<div class="list" id="scout-claims"></div>');
      list0.forEach(function (c) {
        var v = S.VERDICT[c.verdict];
        var item = S.el('<button type="button" class="item"><span class="dot ' + c.verdict + '"></span><span class="q">"' + S.esc(c.quote) + '"</span><span class="v ' + c.verdict + '">' + v.word + '</span></button>');
        item.addEventListener('click', function () { head.click(); pickFromBanner(c); });
        list.appendChild(item);
      });
      banner.appendChild(list);
    });
    banner.addEventListener('keydown', function (e) { if (e.key === 'Escape' && banner.classList.contains('open')) { head.click(); head.focus(); } });
  }

  /* ---------- person chip + pressure note ---------- */
  function personChip() {
    var p = data.person, name = document.querySelector(p.nameSelector);
    if (!name) return;
    var anchor = name.nextElementSibling && name.nextElementSibling.classList.contains('doctor-title') ? name.nextElementSibling : name;
    var h = S.mount('person-chip', 'display:inline-block;vertical-align:middle;margin-left:10px;line-height:1;', anchor.parentNode, anchor.nextSibling);
    var btn = S.el('<button type="button" class="person-chip gel" aria-expanded="false">' + S.ring(18) + S.esc(p.chip) + '</button>');
    h.root.appendChild(btn);
    chip = { h: h, btn: btn };
    var personClaim = claims.filter(function (c) { return c.person; })[0];
    btn.addEventListener('click', function () { if (personClaim) pick(personClaim, true); });
    // dashed underline under the doctor's name too
    if (personClaim) {
      claims.push({ id: 'name', root: p.nameSelector, phrase: p.name, cls: 'person', person: true, hidden: true, els: [], label: 'Person check: ' + p.name + '. No license found.', verdict: 'misleading', quote: p.name });
    }
  }
  function pressureNote() {
    var pr = data.pressure, after = document.querySelector(pr.after);
    if (!after) return;
    var h = S.mount('pressure-note', 'display:block;', after.parentNode, after.nextSibling);
    h.root.appendChild(S.el('<div class="note" role="note">' + S.ring(22) + '<span class="txt">' + S.md(pr.text) + '</span></div>'));
  }

  S.article = function () {
    data = S.DATA.pages.article;
    data.claims.forEach(function (c) {
      var range = S.findRange(c.root, c.phrase);
      if (!range) return;
      var v = S.VERDICT[c.verdict];
      claims.push(Object.assign({}, c, {
        range: range, els: [], cls: c.verdict,
        after: c.id === 'c2' ? '.fda-claim' : null,
        label: 'Claim: "' + c.quote + '". ' + v.word + '. Show what Scout found.'
      }));
    });
    var bannerClaims = claims.slice();
    personChip();
    pressureNote();
    buildBanner(bannerClaims);
    layout();
    window.addEventListener('resize', relayout);
    if (window.ResizeObserver) new ResizeObserver(relayout).observe(document.body);
    window.addEventListener('load', relayout);
    S.report(data.status);
  };
})(Scout);
