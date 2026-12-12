/* Scout UI mock: product page (light treatment).
   Two calm notes: one under the sale timer, one above the reviews. No banner, no dialog. */
var Scout = (globalThis.Scout = globalThis.Scout || {});

(function (S) {
  if (S.product) return;

  function note(after, html, before) {
    if (!after) return null;
    var h = S.mount('note', 'display:block;', after.parentNode, before ? after : after.nextSibling);
    h.root.appendChild(S.el('<div class="note" role="note">' + S.ring(22) + '<span class="txt">' + html + '</span></div>'));
    return h;
  }

  S.product = function () {
    var d = S.DATA.pages.product;
    // Under the urgency block (found by its live timer, then its container).
    var timer = document.getElementById('SaleTimer');
    var urgency = timer && (timer.closest('.urgency') || timer.parentElement);
    note(urgency, S.md(d.timerNote));

    // Count review dates; if most share one day, say so.
    var dates = Array.prototype.map.call(document.querySelectorAll('.review__date'), function (e) { return e.textContent.trim(); });
    if (dates.length) {
      var tally = {}; dates.forEach(function (x) { tally[x] = (tally[x] || 0) + 1; });
      var top = Object.keys(tally).sort(function (a, b) { return tally[b] - tally[a]; })[0];
      if (tally[top] >= Math.ceil(dates.length / 2)) {
        var list = document.querySelector('.reviews-list') || document.querySelector('.review');
        note(list, S.md(d.reviewsNote.replace('{n}', tally[top]).replace('{total}', dates.length).replace('{date}', top)), true);
      }
    }
    S.report(d.status);
  };
})(Scout);
