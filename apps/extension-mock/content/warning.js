/* Scout UI mock: the click warning (Board 1).
   Grows out of the clicked link on a spring, warm dim + one amber halo,
   reasons stream in one by one, then "Checked N sources in N seconds". */
var Scout = (globalThis.Scout = globalThis.Scout || {});

(function (S) {
  if (S.openDialog) return;

  // Shared dialog shell: dim + glass dialog that grows from `origin`.
  // Returns { stage, dialog, close(cb) }.
  S.openDialog = function (opts) {
    var t = S.top();
    if (S._dialog) S._dialog.close(null, true);
    var stage = S.el('<div class="stage"><div class="dim"></div></div>');
    var dialog = S.el('<div class="dialog' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="scout-dlg-title"></div>');
    dialog.innerHTML = opts.html;
    dialog.style.animation = 'none';
    stage.appendChild(dialog);
    t.root.appendChild(stage);

    // Grow out of the element that was clicked.
    var o = opts.origin && opts.origin.getBoundingClientRect ? opts.origin.getBoundingClientRect() : null;
    var d = dialog.getBoundingClientRect();
    if (o && o.width) {
      dialog.style.transformOrigin = Math.round(o.left + o.width / 2 - d.left) + 'px ' + Math.round(o.top + o.height / 2 - d.top) + 'px';
    } else {
      dialog.style.transformOrigin = '50% 50%';
    }
    void dialog.offsetWidth;
    dialog.style.animation = '';

    var prevFocus = opts.returnFocus || document.activeElement;
    var untrap = S.trap(dialog, function () { api.close(opts.onEsc); });
    stage.addEventListener('mousedown', function (e) { if (e.target === stage || e.target.classList.contains('dim')) e.preventDefault(); });

    var closed = false;
    var api = {
      stage: stage, dialog: dialog,
      close: function (cb, instant) {
        if (closed) return; closed = true;
        untrap();
        if (S._dialog === api) S._dialog = null;
        if (opts.onClose) opts.onClose();
        var done = function () { stage.remove(); };
        if (instant) done();
        else { stage.classList.add('closing'); dialog.classList.add('closing'); setTimeout(done, 240); }
        if (prevFocus && prevFocus.focus && !instant) { try { prevFocus.focus({ preventScroll: true }); } catch (e) {} }
        if (cb) cb();
      }
    };
    S._dialog = api;
    setTimeout(function () {
      var first = dialog.querySelector('[data-autofocus]') || dialog.querySelector('h2');
      if (first) { if (!first.hasAttribute('tabindex') && first.tagName === 'H2') first.setAttribute('tabindex', '-1'); first.focus({ preventScroll: true }); }
    }, 60);
    return api;
  };

  // The click warning itself.
  // opts: { finding, origin, onContinue, onBack }
  S.openWarning = function (opts) {
    var f = opts.finding;
    var html =
      '<div class="dlg-head"><span class="brand">' + S.ring(36, 'is-busy') + 'Scout</span>' + S.pill(f.level) + '</div>' +
      '<h2 id="scout-dlg-title" class="dlg-title">Before you go, here\'s what Scout found</h2>' +
      '<div class="reasons" aria-live="polite"></div>' +
      '<div class="status-row">' +
        '<span class="loader" role="status"></span>' +
        '<button type="button" class="ghost read"></button>' +
      '</div>' +
      '<div class="choice-row">' +
        '<button type="button" class="choice gel back">Go back</button>' +
        '<button type="button" class="choice gel go">Continue anyway</button>' +
      '</div>';

    var timers = [], iv;
    var reader;
    var dlg = S.openDialog({
      html: html, origin: opts.origin, onEsc: opts.onBack,
      onClose: function () { timers.forEach(clearTimeout); clearInterval(iv); if (reader) reader.stop(); }
    });
    var D = dlg.dialog;
    var list = D.querySelector('.reasons');
    var loader = D.querySelector('.loader');
    var ring = D.querySelector('.ring');
    var title = D.querySelector('h2');

    var skel = S.el('<div class="skel-row" aria-hidden="true"><span class="skel a"></span><span class="lines"><span class="skel l" style="width:88%"></span><span class="skel l" style="width:55%"></span></span></div>');
    list.appendChild(skel);

    var phase = 0;
    function showPhase() {
      loader.innerHTML = '<svg class="spin" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="rgba(31,41,51,.18)" stroke-width="2"/><path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="#1f2933" stroke-width="2" stroke-linecap="round"/></svg>' +
        '<span class="shim">' + S.esc(f.phases[phase % f.phases.length]) + '</span>';
    }
    showPhase();
    iv = setInterval(function () { phase++; showPhase(); }, 900);

    function addReason(r, i) {
      var row = S.el('<div class="reason rise">' +
        '<span class="ico ' + r.kind + '">' + S.icon(r.icon, 20, 2) + '</span>' +
        '<span class="body"><span class="txt">' + S.md(r.text) + '</span>' + S.sourceChip(i + 1, r.source, r.url) + '</span></div>');
      var chip = row.querySelector('.chip');
      var on = function () { row.classList.add('lit'); }, off = function () { row.classList.remove('lit'); };
      chip.addEventListener('mouseenter', on); chip.addEventListener('mouseleave', off);
      chip.addEventListener('focus', on); chip.addEventListener('blur', off);
      list.insertBefore(row, skel);
    }
    var at = [700, 1600, 2900];
    f.reasons.forEach(function (r, i) {
      timers.push(S.later(at[i] || (700 + i * 1000), function () {
        addReason(r, i);
        if (i === f.reasons.length - 1) finish();
      }));
    });
    function finish() {
      clearInterval(iv);
      skel.remove();
      ring.classList.remove('is-busy');
      loader.innerHTML = '<svg class="rise" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1d7a3a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7"/></svg>' +
        '<span class="rise done">Checked ' + f.checked.sources + ' sources in ' + f.checked.seconds + ' seconds</span>';
    }

    reader = S.reader(D.querySelector('.read'), function () {
      var rows = list.querySelectorAll('.reason');
      var parts = [{ text: title.textContent, el: title }];
      Array.prototype.forEach.call(rows, function (row) { parts.push({ text: row.querySelector('.txt').textContent, el: row }); });
      parts.push({ text: 'You can go back, or continue anyway. It is your choice.', el: null });
      return parts;
    });

    D.querySelector('.back').addEventListener('click', function () { dlg.close(opts.onBack); });
    D.querySelector('.go').addEventListener('click', function () { dlg.close(); if (opts.onContinue) opts.onContinue(); });
    return dlg;
  };
})(Scout);
