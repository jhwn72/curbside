/* Scout UI mock: Stop-level card for /support/ (computer "locked") and /giftcard/ (gift card fee).
   Muted red only here. Calm, full width, explains what's going on and who to call.
   It informs and never blocks: "Stay on this page" folds it into a small pill. */
var Scout = (globalThis.Scout = globalThis.Scout || {});

(function (S) {
  if (S.stop) return;

  S.stop = function (key) {
    var d = S.DATA.pages[key], c = d.card, fam = S.settings.family;
    var t = S.top();
    var wrap = S.el('<div class="stop-wrap"><div class="dim"></div></div>');
    var card = S.el('<section class="stop-card" role="alertdialog" aria-modal="true" aria-labelledby="scout-stop-title" aria-describedby="scout-stop-what">' +
      '<div class="dlg-head"><span class="brand">' + S.ring(36) + 'Scout</span>' + S.pill('stop') + '</div>' +
      '<h2 id="scout-stop-title" class="dlg-title" tabindex="-1">' + S.esc(c.title) + '</h2>' +
      '<div class="cols">' +
        '<div style="display:flex;flex-direction:column;gap:16px">' +
          '<p id="scout-stop-what" class="what">' + S.md(c.what) + '</p>' +
          '<div class="call"><span class="t">Before you call or pay anyone, talk to <b>someone you trust</b>.</span>' +
            '<button type="button" class="soft-btn gel ask">Ask ' + S.esc(fam.name) + '</button></div>' +
        '</div>' +
        '<div class="rule"><span class="ey">' + S.icon('stop', 16, 2.2) + 'Good to know</span><p>' + S.md(c.rule) + '</p>' + S.sourceChip(1, c.source, c.url) + '</div>' +
      '</div>' +
      '<div class="status-row"><div class="choice-row" style="flex:1">' +
        '<button type="button" class="choice gel leave">Leave this page</button>' +
        '<button type="button" class="choice gel stay">Stay on this page</button>' +
      '</div><button type="button" class="ghost read"></button></div>' +
      '</section>');
    wrap.appendChild(card);
    t.root.appendChild(wrap);

    var reader = S.reader(card.querySelector('.read'), function () {
      return [
        { text: c.title, el: card.querySelector('h2') },
        { text: card.querySelector('.what').textContent, el: card.querySelector('.what') },
        { text: card.querySelector('.rule p').textContent, el: card.querySelector('.rule') },
        { text: 'Before you call or pay anyone, talk to someone you trust.', el: card.querySelector('.call') }
      ];
    });
    var untrap = S.trap(card, stay);
    setTimeout(function () { card.querySelector('h2').focus({ preventScroll: true }); }, 60);

    var mini;
    function stay() {
      reader.stop(); untrap(); wrap.remove();
      mini = S.el('<button type="button" class="stop-mini gel">' + S.icon('stop', 18, 2.2) + 'Scout: Stop and call someone you trust</button>');
      mini.addEventListener('click', function () { mini.remove(); t.root.appendChild(wrap); untrap = S.trap(card, stay); card.querySelector('h2').focus(); });
      t.root.appendChild(mini);
    }
    card.querySelector('.stay').addEventListener('click', stay);
    card.querySelector('.leave').addEventListener('click', function () {
      reader.stop();
      // Close the tab if Scout's "Continue anyway" opened it, otherwise go back.
      try { window.close(); } catch (e) {}
      setTimeout(function () { if (history.length > 1) history.back(); else location.replace('about:blank'); }, 150);
    });
    card.querySelector('.ask').addEventListener('click', function () {
      S.toast('Scout let ' + fam.name + ' know', fam.name + ' will get a text asking them to call you about this page.');
    });
    S.report(d.status);
  };
})(Scout);
