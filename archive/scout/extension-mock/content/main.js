/* Scout UI mock: picks what to run for the current page. */
var Scout = (globalThis.Scout = globalThis.Scout || {});

(function (S) {
  if (S.started || window.top !== window) return;
  S.started = true;

  S.loadSettings().then(function () {
    var key = S.pageKey();
    switch (key) {
      case 'feed': S.feed(); break;
      case 'article': S.article(); break;
      case 'product': S.product(); break;
      case 'checkout': S.checkout(); break;
      case 'support':
      case 'giftcard': S.stop(key); break;
      default:
        // Legit pages (/garden/, /library/, /shoes/) and anything else: stay quiet.
        var p = S.DATA.pages[key];
        S.report(p ? p.status : { level: 'ok', title: 'Scout is on', sub: 'Nothing to check on this page.' });
    }
  });
})(Scout);
