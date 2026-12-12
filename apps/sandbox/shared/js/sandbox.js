/* Scout sandbox housekeeping. Included on every page. */
(function () {
  var params = new URLSearchParams(location.search);

  // Strict mode: strip the data-sb helper attributes so detection runs on the realistic DOM only.
  function strip() {
    document.querySelectorAll('[data-sb]').forEach(function (el) { el.removeAttribute('data-sb'); });
  }
  if (params.get('strict') === '1') {
    strip();
    new MutationObserver(strip).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-sb'] });
  }

  // Safety net: no form ever submits anywhere.
  document.addEventListener('submit', function (e) {
    if (!e.defaultPrevented) e.preventDefault();
  }, false);

  // Footer label.
  function label() {
    if (document.getElementById('scout-sandbox-label')) return;
    var css = document.createElement('style');
    css.textContent = '#scout-sandbox-label{position:fixed;left:8px;bottom:6px;z-index:2147483000;font:11px/1.3 -apple-system,system-ui,sans-serif;color:#777;opacity:.55;pointer-events:none;letter-spacing:.01em}';
    document.head.appendChild(css);
    var el = document.createElement('div');
    el.id = 'scout-sandbox-label';
    el.setAttribute('aria-hidden', 'true');
    el.textContent = 'Scout sandbox, not a real site';
    document.body.appendChild(el);
  }
  if (document.body) label(); else document.addEventListener('DOMContentLoaded', label);
})();
