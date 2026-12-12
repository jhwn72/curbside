/* Scout UI mock: options page. Saves to chrome.storage.local (localStorage when opened as a plain file).
   Content scripts listen for changes, so open pages update right away. */
(function () {
  var D = Scout.DATA;
  var hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  var KEY = 'scoutSettings';
  var s;

  function merge(v) {
    var d = D.defaults, o = v || {};
    return { textScale: o.textScale || d.textScale, voiceRate: o.voiceRate || d.voiceRate, reducedMotion: !!o.reducedMotion, family: Object.assign({}, d.family, o.family || {}) };
  }
  function $(id) { return document.getElementById(id); }

  var savedT;
  function save() {
    if (hasChrome) { var o = {}; o[KEY] = s; chrome.storage.local.set(o); }
    else localStorage.setItem(KEY, JSON.stringify(s));
    $('saved').textContent = 'Saved';
    clearTimeout(savedT); savedT = setTimeout(function () { $('saved').textContent = ''; }, 1800);
  }
  function paint() {
    document.documentElement.style.setProperty('--scout-text-scale', String(s.textScale));
    document.documentElement.classList.toggle('rm', s.reducedMotion);
    $('big').setAttribute('aria-checked', s.textScale > 1 ? 'true' : 'false');
    $('rm').setAttribute('aria-checked', s.reducedMotion ? 'true' : 'false');
    Array.prototype.forEach.call(document.querySelectorAll('#rate [data-rate]'), function (b) {
      b.setAttribute('aria-checked', Math.abs(parseFloat(b.dataset.rate) - s.voiceRate) < 0.01 ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.fam-name'), function (e) { e.textContent = s.family.name || 'your contact'; });
  }

  function init(v) {
    s = merge(v);
    $('fname').value = s.family.name;
    $('frel').value = s.family.relation;
    paint();
  }

  $('big').addEventListener('click', function () { s.textScale = s.textScale > 1 ? 1 : 1.25; paint(); save(); });
  $('rm').addEventListener('click', function () { s.reducedMotion = !s.reducedMotion; paint(); save(); });

  var rates = Array.prototype.slice.call(document.querySelectorAll('#rate [data-rate]'));
  rates.forEach(function (b, i) {
    b.addEventListener('click', function () { s.voiceRate = parseFloat(b.dataset.rate); paint(); save(); });
    b.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      var n = rates[(i + d + rates.length) % rates.length]; n.focus(); n.click();
    });
  });
  $('try').addEventListener('click', function () {
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance('This website was created 9 days ago.');
    u.rate = s.voiceRate; speechSynthesis.speak(u);
  });
  ['fname', 'frel'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      s.family = { name: $('fname').value.trim() || D.defaults.family.name, relation: $('frel').value.trim() };
      paint(); save();
    });
  });

  if (hasChrome) chrome.storage.local.get(KEY, function (r) { init(r && r[KEY]); });
  else { var v = null; try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {} init(v); }
})();
