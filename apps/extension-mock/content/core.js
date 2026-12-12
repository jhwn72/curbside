/* Scout UI mock: shared helpers for every content feature.
   - settings (chrome.storage.local, or localStorage when run by the dev loader)
   - shadow-DOM hosts, so page CSS can't touch Scout and Scout can't touch the page
   - icons, the ring, toasts, read aloud, focus handling */
var Scout = (globalThis.Scout = globalThis.Scout || {});

(function (S) {
  if (S.core) return;
  S.core = true;

  var hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  var KEY = 'scoutSettings';

  /* ---------- Settings ---------- */
  function merge(v) {
    var d = S.DATA.defaults, o = v || {};
    return {
      textScale: o.textScale || d.textScale,
      voiceRate: o.voiceRate || d.voiceRate,
      reducedMotion: !!o.reducedMotion,
      family: Object.assign({}, d.family, o.family || {})
    };
  }
  S.settings = merge();
  var listeners = [];
  S.onSettings = function (fn) { listeners.push(fn); };
  function applySettings(v) {
    S.settings = merge(v);
    S.hosts.forEach(applyHost);
    listeners.forEach(function (fn) { try { fn(S.settings); } catch (e) {} });
  }
  S.loadSettings = function () {
    return new Promise(function (res) {
      if (hasChrome) {
        chrome.storage.local.get(KEY, function (r) { applySettings(r && r[KEY]); res(S.settings); });
        chrome.storage.onChanged.addListener(function (ch, area) { if (area === 'local' && ch[KEY]) applySettings(ch[KEY].newValue); });
      } else {
        try { applySettings(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { applySettings(null); }
        res(S.settings);
      }
    });
  };

  /* ---------- Reduced motion ---------- */
  var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  S.reduced = function () { return !!(S.settings.reducedMotion || (mq && mq.matches)); };
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { S.hosts.forEach(applyHost); });

  /* ---------- Shadow hosts ---------- */
  S.hosts = [];
  var FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Helvetica Neue", "Segoe UI", sans-serif';
  function applyHost(host) {
    host.style.setProperty('--scout-text-scale', String(S.settings.textScale));
    host.classList.toggle('rm', S.reduced());
  }
  // Creates <scout-ui> with an open shadow root holding Scout's styles.
  // style: inline host style (inline beats page CSS); where: parent node; before: insert before this node.
  S.mount = function (name, style, where, before) {
    var host = document.createElement('scout-ui');
    host.setAttribute('data-scout', name);
    // all:initial blocks the page's inherited styles; inline wins over page CSS, so the basics are set here too.
    host.setAttribute('style', 'all:initial;font-family:' + FONT + ';color:#1F2933;line-height:1.4;-webkit-font-smoothing:antialiased;' + (style || ''));
    var root = host.attachShadow({ mode: 'open' });
    var st = document.createElement('style');
    st.textContent = S.CSS;
    root.appendChild(st);
    applyHost(host);
    S.hosts.push(host);
    var parent = where || document.documentElement;
    if (before) parent.insertBefore(host, before); else parent.appendChild(host);
    return { host: host, root: root };
  };
  S.unmount = function (h) {
    if (!h) return;
    var i = S.hosts.indexOf(h.host); if (i >= 0) S.hosts.splice(i, 1);
    if (h.host.parentNode) h.host.parentNode.removeChild(h.host);
  };

  // One fixed, full-viewport layer for dialogs, toasts, banners and stop cards.
  var top;
  S.top = function () {
    if (!top || !top.host.isConnected) top = S.mount('top', 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;');
    return top;
  };

  /* ---------- Small helpers ---------- */
  S.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  // **bold** -> <b>, everything else escaped
  S.md = function (s) { return S.esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); };
  S.plain = function (s) { return String(s).replace(/\*\*/g, ''); };
  S.el = function (html) { var t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  S.later = function (ms, fn) { return setTimeout(fn, S.reduced() ? Math.min(ms, 200) : ms); };
  S.money = function (n) { return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  S.pageKey = function (path) { var m = (path || location.pathname).match(/^\/([^\/]+)/); return m ? m[1] : 'home'; };

  S.ring = function (size, extra) {
    return '<span class="ring' + (size <= 26 ? ' sm' : '') + (extra ? ' ' + extra : '') + '" style="width:' + size + 'px;height:' + size + 'px" aria-hidden="true"></span>';
  };

  var P = {
    license: '<path d="M4 6h16v12H4zM8 10h3M8 14h6M15 10h1"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    calendar: '<path d="M4 6h16v14H4zM4 10h16M9 3v4M15 3v4"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    gift: '<path d="M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-1.5-3-5-3.5-5-1.5S10 7 12 7zM12 7c1.5-3 5-3.5 5-1.5S14 7 12 7z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z"/>',
    out: '<path d="M7 17 17 7M9 7h8v8"/>',
    check: '<path d="M5 12.5 10 17 19 7"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    speaker: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    // severity icons (icon + word, never color alone)
    look: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    serious: '<path d="M12 3.5l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
    stop: '<path d="M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2z"/><path d="M12 8v5M12 16v.5"/>'
  };
  S.icon = function (name, size, sw, extra) {
    return '<svg width="' + (size || 20) + '" height="' + (size || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + P[name] + '</svg>';
  };
  S.SEVERITY = {
    look: { word: 'Worth a closer look', icon: 'look' },
    serious: { word: 'Be careful', icon: 'serious' },
    stop: { word: 'Stop and call someone you trust', icon: 'stop' }
  };
  S.pill = function (level) {
    var v = S.SEVERITY[level]; if (!v) return '';
    return '<span class="pill ' + level + '">' + S.icon(v.icon, 16, 2.2) + v.word + '</span>';
  };
  S.VERDICT = {
    contradicted: { word: 'Contradicted', icon: 'serious' },
    unsupported: { word: 'Not supported', icon: 'serious' },
    misleading: { word: 'Misleading', icon: 'look' }
  };
  S.sourceChip = function (n, source, url) {
    return '<a class="chip" href="' + S.esc(url) + '" target="_blank" rel="noopener noreferrer">' +
      (n ? '<span class="n">' + n + '</span>' : '') + S.esc(source) + S.icon('out', 14, 2.2) +
      '<span class="vh"> (opens in a new tab)</span></a>';
  };
  S.eqBars = function () { return '<span class="eqbars" aria-hidden="true"><span class="eq"></span><span class="eq" style="animation-delay:.3s"></span><span class="eq" style="animation-delay:.15s"></span></span>'; };

  /* ---------- Toast ---------- */
  var toastEl, toastT;
  S.toast = function (title, sub, where) {
    var t = S.top();
    if (toastEl) toastEl.remove();
    clearTimeout(toastT);
    toastEl = S.el('<div class="toast ' + (where || 'top') + '" role="status">' + S.ring(26) +
      '<span class="t"><b>' + S.esc(title) + '</b>' + (sub ? '<span>' + S.esc(sub) + '</span>' : '') + '</span></div>');
    t.root.appendChild(toastEl);
    var el = toastEl;
    toastT = setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 320); }, 4200);
  };

  /* ---------- Read aloud (speechSynthesis, karaoke highlight) ---------- */
  // parts: [{ text, el }] ; button: the toggle button ; returns controller
  S.reader = function (button, getParts) {
    var reading = false, timers = [], lit = null;
    function label() {
      button.innerHTML = reading ? S.eqBars() + 'Stop reading' : S.icon('speaker', 18, 1.8) + 'Read this to me';
      button.setAttribute('aria-pressed', reading ? 'true' : 'false');
    }
    function light(el) { if (lit) lit.classList.remove('reading'); lit = el || null; if (lit) lit.classList.add('reading'); }
    function stop() {
      reading = false; timers.forEach(clearTimeout); timers = [];
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
      light(null); label();
    }
    function start() {
      var parts = getParts();
      reading = true; label();
      var ss = window.speechSynthesis;
      if (!ss || typeof SpeechSynthesisUtterance === 'undefined') {
        parts.forEach(function (p, i) { timers.push(setTimeout(function () { light(p.el); }, i * 2600)); });
        timers.push(setTimeout(stop, parts.length * 2600));
        return;
      }
      ss.cancel();
      parts.forEach(function (p, i) {
        var u = new SpeechSynthesisUtterance(S.plain(p.text));
        u.rate = S.settings.voiceRate || 0.9;
        u.onstart = function () { if (reading) light(p.el); };
        if (i === parts.length - 1) { u.onend = stop; u.onerror = stop; }
        ss.speak(u);
      });
    }
    button.addEventListener('click', function () { if (reading) stop(); else start(); });
    label();
    return { stop: stop };
  };

  /* ---------- Focus handling for dialogs ---------- */
  S.focusables = function (root) {
    return Array.prototype.slice.call(root.querySelectorAll('button, a[href], input, select, [tabindex]:not([tabindex="-1"])'))
      .filter(function (e) { return !e.disabled && e.offsetParent !== null; });
  };
  // Keeps Tab inside `box` (in a shadow root) and calls onEsc on Escape.
  S.trap = function (box, onEsc) {
    function key(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onEsc(); return; }
      if (e.key !== 'Tab') return;
      var f = S.focusables(box); if (!f.length) return;
      var active = box.getRootNode().activeElement;
      var i = f.indexOf(active);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i === -1)) { e.preventDefault(); f[0].focus(); }
    }
    box.addEventListener('keydown', key);
    return function () { box.removeEventListener('keydown', key); };
  };

  /* ---------- Find text on the page (for claims) ---------- */
  // Returns a Range covering `phrase` inside the first element matching `rootSel`, or null.
  S.findRange = function (rootSel, phrase) {
    var roots = document.querySelectorAll(rootSel);
    var needle = phrase.toLowerCase();
    for (var r = 0; r < roots.length; r++) {
      var nodes = [], text = '';
      var w = document.createTreeWalker(roots[r], NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) { return n.parentElement && n.parentElement.closest('scout-ui') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }
      });
      var n;
      while ((n = w.nextNode())) { nodes.push({ n: n, start: text.length }); text += n.data; }
      var at = text.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      var end = at + phrase.length, range = document.createRange();
      for (var i = 0; i < nodes.length; i++) {
        var s = nodes[i].start, e = s + nodes[i].n.data.length;
        if (at >= s && at <= e && !range.__s) { range.setStart(nodes[i].n, at - s); range.__s = 1; }
        if (end >= s && end <= e) { range.setEnd(nodes[i].n, end - s); return range; }
      }
    }
    return null;
  };

  /* ---------- Tell the toolbar what Scout sees on this tab ---------- */
  S.report = function (status) {
    S.status = status;
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      try { chrome.runtime.sendMessage({ type: 'scout:status', status: status }, function () { void (chrome.runtime.lastError); }); } catch (e) {}
    }
  };
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg, sender, reply) {
      if (msg && msg.type === 'scout:get-status') { reply(S.status || null); return; }
      if (msg && msg.type === 'scout:ask-family') {
        var f = S.settings.family;
        S.toast('Scout let ' + f.name + ' know', f.name + ' will get a text with a link to this page.');
        reply(true);
      }
    });
  }
})(Scout);
