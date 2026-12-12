/* Scout UI mock: toolbar popup.
   Status comes from the page's content script when it can answer, otherwise from mock-data.js by URL.
   Open popup.html?page=feed (or article, checkout, support, garden…) to preview it outside Chrome. */
(function () {
  var D = Scout.DATA;
  var hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  var KEY = 'scoutSettings';
  var settings = merge(null);
  var tabId = null;

  function merge(v) {
    var d = D.defaults, o = v || {};
    return { textScale: o.textScale || d.textScale, voiceRate: o.voiceRate || d.voiceRate, reducedMotion: !!o.reducedMotion, family: Object.assign({}, d.family, o.family || {}) };
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function md(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); }
  var ICON = {
    look: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    serious: '<path d="M12 3.5l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
    stop: '<path d="M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2z"/><path d="M12 8v5M12 16v.5"/>',
    ok: '<path d="M5 12.5 10 17 19 7"/>'
  };
  function svg(name, size) { return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[name] + '</svg>'; }
  var WORD = { look: 'Worth a closer look', serious: 'Be careful', stop: 'Stop and call someone you trust', ok: 'Looks normal' };

  function keyFromUrl(url) {
    try {
      var u = new URL(url);
      if (u.host !== 'localhost:4300') return null;
      var m = u.pathname.match(/^\/([^\/]+)/); return m ? m[1] : 'home';
    } catch (e) { return null; }
  }

  function render(key, live) {
    var page = key && D.pages[key];
    var st = live || (page && page.status) || { level: 'ok', title: 'Scout is on', sub: 'Scout checks pages, ads and checkouts as you go. Nothing to check on this page.' };
    if (st.level === 'ok' && st.title === 'Looks normal') st = Object.assign({}, st, { title: 'This page looks normal', sub: 'Nothing here needs a closer look.' });
    document.getElementById('title').textContent = st.title;
    document.getElementById('sub').textContent = st.sub || '';
    document.getElementById('pill').innerHTML = '<span class="pill ' + st.level + '">' + svg(st.level, 16) + WORD[st.level] + '</span>';
    var checks = (page && page.checks) || ['Websites you visit', 'Ads and links before you click', 'Checkout pages before you pay'];
    document.getElementById('checks').innerHTML = checks.map(function (c) { return '<li>' + svg('ok', 16) + '<span>' + md(c) + '</span></li>'; }).join('');
  }

  function applySettings() {
    document.documentElement.style.setProperty('--scout-text-scale', String(settings.textScale));
    document.documentElement.classList.toggle('rm', settings.reducedMotion);
    var f = settings.family;
    document.getElementById('fname').textContent = f.name;
    document.getElementById('frel').textContent = f.relation;
    document.getElementById('initial').textContent = (f.name || '?').charAt(0).toUpperCase();
    document.getElementById('ask').textContent = 'Ask ' + f.name;
    document.getElementById('big').setAttribute('aria-checked', settings.textScale > 1 ? 'true' : 'false');
  }
  function save() {
    if (hasChrome) { var o = {}; o[KEY] = settings; chrome.storage.local.set(o); }
    else localStorage.setItem(KEY, JSON.stringify(settings));
  }

  document.getElementById('big').addEventListener('click', function () {
    settings.textScale = settings.textScale > 1 ? 1 : 1.25;
    applySettings(); save();
  });
  document.getElementById('settings').addEventListener('click', function () {
    if (hasChrome && chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
    else location.href = '../options/options.html';
  });
  document.getElementById('ask').addEventListener('click', function () {
    var btn = this, name = settings.family.name;
    if (hasChrome && tabId != null) chrome.tabs.sendMessage(tabId, { type: 'scout:ask-family' }, function () { void chrome.runtime.lastError; });
    btn.outerHTML = '<span class="sent" role="status">' + esc(name) + ' will get a text</span>';
  });
  document.getElementById('weekly').textContent = D.weekly;

  function start(key, live) { render(key, live); applySettings(); }

  if (hasChrome) {
    chrome.storage.local.get(KEY, function (r) {
      settings = merge(r && r[KEY]);
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        var tab = tabs && tabs[0];
        var key = tab && tab.url ? keyFromUrl(tab.url) : null;
        if (!tab || !key) return start(null);
        tabId = tab.id;
        chrome.tabs.sendMessage(tab.id, { type: 'scout:get-status' }, function (live) {
          void chrome.runtime.lastError;
          start(key, live || null);
        });
      });
    });
  } else {
    try { settings = merge(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) {}
    start(new URLSearchParams(location.search).get('page'));
  }
})();
