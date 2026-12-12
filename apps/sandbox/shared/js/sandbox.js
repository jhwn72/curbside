/* Shared housekeeping (strict mode + form safety net). Included on every page. Adds nothing visible. */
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

})();
