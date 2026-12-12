/* Scout UI mock: checkout summary (Board 4).
   Reads the real page: the total, the pre-checked add-on and the fine print under Pay now.
   Opens on load and again on Pay now until the person chooses "Continue to payment". */
var Scout = (globalThis.Scout = globalThis.Scout || {});

(function (S) {
  if (S.checkout) return;
  var ok = false, dlg = null;

  function parseMoney(s) { var m = String(s || '').match(/\$\s*([\d,]+\.\d{2})/); return m ? parseFloat(m[1].replace(/,/g, '')) : null; }

  function read() {
    var totalEl = document.getElementById('Total') || document.querySelector('._total strong');
    var addon = document.getElementById('express_protection');
    var addonLabel = addon && (addon.closest('label') || document.querySelector('label[for="express_protection"]'));
    var fine = document.querySelector('._fine');
    var fineText = fine ? fine.textContent.trim() : '';
    var m = fineText.match(/\$([\d.]+)\s+every\s+(\d+)\s+days\s+starting\s+(\d+)\s+days/i);
    var today = parseMoney(totalEl && totalEl.textContent) || 39.95;
    var monthly = m ? parseFloat(m[1]) : 89.95, every = m ? +m[2] : 30, start = m ? +m[3] : 14;
    var charges = 0; for (var d = start; d <= 365; d += every) charges++;
    var sentence = fineText.match(/You will be charged.*?\.(?=\s|$)/i);
    return {
      totalEl: totalEl, addon: addon, addonPrice: parseMoney(addonLabel && addonLabel.textContent) || 9.99,
      today: today, monthly: monthly, every: every, start: start,
      year: Math.round(today + charges * monthly), quote: sentence ? sentence[0] : fineText, byPhone: /by phone/i.test(fineText)
    };
  }

  function addonHtml(r) {
    if (r.addon && r.addon.checked) {
      return '<div class="addon"><span class="t">A <b>' + S.money(r.addonPrice) + ' add-on</b> was already checked for you. It isn\'t in the total, so today you\'d really pay <b>' + S.money(r.today + r.addonPrice) + '</b>.</span>' +
        '<button type="button" class="soft-btn gel uncheck">Uncheck it</button></div>';
    }
    if (r.addon) {
      return '<div class="addon done" role="status">' + S.icon('check', 18, 2.6, ' style="color:#1d7a3a;flex:none"') + '<span class="t">Add-on removed. Today you\'ll pay ' + S.money(r.today) + '.</span></div>';
    }
    return '';
  }

  function open(origin) {
    if (dlg) return;
    var r = read(), d = S.DATA.pages.checkout, fam = S.settings.family;
    var html =
      '<span class="brand">' + S.ring(32) + 'Scout</span>' +
      '<h2 id="scout-dlg-title" class="dlg-title">Before you pay ' + S.money(r.today) + ', here\'s what Scout found</h2>' +
      '<div class="box">' +
        '<span class="lead">This isn\'t a one-time purchase. The small print signs you up for <b>a monthly charge</b>.</span>' +
        '<div class="tl" role="list" aria-label="When you would be charged">' +
          '<span class="line" aria-hidden="true"></span>' +
          '<span class="stop-pt" role="listitem"><span class="pt" style="background:#F5A524"></span><b>' + S.money(r.today) + '</b><span class="w">Today</span></span>' +
          '<span class="stop-pt" role="listitem"><span class="pt" style="background:#E57A1A"></span><b style="color:var(--scout-serious-text)">' + S.money(r.monthly) + '</b><span class="w">In ' + r.start + ' days</span></span>' +
          '<span class="stop-pt" role="listitem"><span class="pt" style="background:#D9480F"></span><b style="color:var(--scout-serious-text)">' + S.money(r.monthly) + '</b><span class="w">Every ' + r.every + ' days after</span></span>' +
        '</div>' +
        '<span class="year">That\'s about <b>$' + r.year.toLocaleString('en-US') + ' in the first year</b>' + (r.byPhone ? ', and you can only cancel by phone.' : '.') + '</span>' +
        '<span class="quote">"' + S.esc(r.quote) + '"</span>' +
      '</div>' +
      '<div class="addon-slot">' + addonHtml(r) + '</div>' +
      '<div class="tiles">' + d.seller.map(function (t) { return '<span class="tile"><span>' + S.esc(t.label) + '</span><b>' + S.esc(t.value) + '</b></span>'; }).join('') + '</div>' +
      '<div class="choice-row"><button type="button" class="choice gel back">Go back</button><button type="button" class="choice gel go">Continue to payment</button></div>' +
      '<button type="button" class="text-link ask">Ask ' + S.esc(fam.name) + ' first</button>';

    dlg = S.openDialog({ html: html, origin: origin, wide: true, onClose: function () { dlg = null; } });
    var D = dlg.dialog;
    function wireAddon() {
      var b = D.querySelector('.uncheck');
      if (!b) return;
      b.addEventListener('click', function () {
        var box = read().addon;
        if (box && box.checked) {
          box.click(); // a real click, so the page's own listeners run
          if (box.checked) { box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true })); }
        }
        D.querySelector('.addon-slot').innerHTML = addonHtml(read());
        var st = D.querySelector('.addon.done'); if (st) { st.setAttribute('tabindex', '-1'); st.focus({ preventScroll: true }); }
      });
    }
    wireAddon();
    D.querySelector('.back').addEventListener('click', function () { dlg.close(); });
    D.querySelector('.go').addEventListener('click', function () {
      ok = true; dlg.close();
      var card = document.getElementById('number');
      if (card) setTimeout(function () { card.focus(); }, 260);
    });
    D.querySelector('.ask').addEventListener('click', function () {
      var amt = S.money(read().today);
      dlg.close();
      S.toast('Scout let ' + fam.name + ' know', fam.name + ' will get a text that you\'re about to pay ' + amt + ' here.');
    });
  }

  function onPay(e) {
    if (ok) return;
    var b = e.target.closest && e.target.closest('#checkout-pay-button, button[type="submit"]._pay');
    if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
    open(b);
  }

  S.checkout = function () {
    window.addEventListener('click', onPay, true);
    window.addEventListener('submit', function (e) {
      if (ok || !e.target.querySelector || !e.target.querySelector('#checkout-pay-button')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      open(document.getElementById('checkout-pay-button'));
    }, true);
    var d = S.DATA.pages.checkout;
    S.report(d.status);
    setTimeout(function () { open(document.getElementById('Total') || document.querySelector('._total')); }, S.reduced() ? 200 : 700);
  };
})(Scout);
