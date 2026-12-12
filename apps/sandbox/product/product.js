(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // Toast for links that go nowhere in the demo.
  var toast = $('#StoreToast'), toastTimer;
  function showToast(msg) {
    toast.textContent = msg || "This page isn't available in the demo.";
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('is-visible'); }, 2200);
  }
  $$('.js-na').forEach(function (el) {
    el.addEventListener('click', function (e) { e.preventDefault(); showToast(); });
  });

  // Gallery thumbnails.
  var main = $('#MainMedia'), facts = $('#FactsPanel');
  $$('.thumbnail').forEach(function (btn) {
    btn.addEventListener('click', function () {
      $$('.thumbnail').forEach(function (b) { b.removeAttribute('aria-current'); });
      btn.setAttribute('aria-current', 'true');
      if (btn.dataset.facts) { facts.hidden = false; return; }
      facts.hidden = true;
      main.src = btn.dataset.src;
      main.alt = btn.dataset.alt;
    });
  });

  // Sale timer: always starts at 04:59 on load (not persisted, like the real ones).
  var left = 299, clock = $('#SaleTimer');
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function tick() {
    clock.textContent = pad(Math.floor(left / 60)) + ':' + pad(left % 60);
    if (left > 0) left -= 1; else left = 299;
  }
  tick();
  setInterval(tick, 1000);

  // "People viewing" counter drifts a little.
  var viewers = $('#Viewers'), v = 23;
  setInterval(function () {
    v = Math.max(17, Math.min(31, v + Math.round(Math.random() * 4 - 2)));
    viewers.textContent = v;
  }, 4000);

  // Bundle selection.
  var form = $('#product-form-template--18734219231415__main');
  var variantInput = $('.product-variant-id', form);
  var atcTotal = $('#AtcTotal'), stickySelect = $('#StickySelect'), stickyPrice = $('#StickyPrice');
  function selected() { return $('input[name="bundle"]:checked', form); }
  function sync() {
    var r = selected();
    variantInput.value = r.dataset.variant;
    atcTotal.textContent = '$' + r.dataset.total;
    stickySelect.value = r.value;
    stickyPrice.textContent = '$' + r.dataset.total;
  }
  $$('input[name="bundle"]', form).forEach(function (r) { r.addEventListener('change', sync); });
  stickySelect.addEventListener('change', function () {
    var r = $('input[name="bundle"][value="' + stickySelect.value + '"]', form);
    r.checked = true; sync();
  });
  sync();

  function goToCheckout() {
    var strict = new URLSearchParams(location.search).get('strict') === '1' ? '&strict=1' : '';
    location.href = '/checkout/?bundle=' + encodeURIComponent(selected().value) + strict;
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('#ProductSubmitButton-template--18734219231415__main');
    btn.setAttribute('aria-disabled', 'true');
    btn.style.opacity = '.85';
    setTimeout(goToCheckout, 250);
  });
  $('#QuickPayButton').addEventListener('click', goToCheckout);
  $('#StickyAtcButton').addEventListener('click', goToCheckout);

  // Sticky add to cart once the main button scrolls away.
  var sticky = $('#StickyAtc'), mainBtn = $('#ProductSubmitButton-template--18734219231415__main');
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      var e = entries[0];
      var show = !e.isIntersecting && e.boundingClientRect.top < 0;
      sticky.classList.toggle('is-visible', show);
      sticky.setAttribute('aria-hidden', show ? 'false' : 'true');
    }).observe(mainBtn);
  }

  // Helpful votes.
  $$('.js-helpful').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.voted) return;
      b.dataset.voted = '1';
      var s = $('span', b); s.textContent = String(parseInt(s.textContent, 10) + 1);
      b.style.color = '#14284B';
    });
  });

  // Newsletter (never submits).
  $('#NewsletterForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('#NewsletterEmail').value.trim();
    $('#NewsletterMsg').textContent = /.+@.+\..+/.test(email) ? 'Thanks for subscribing!' : 'Please enter a valid email address.';
  });
})();
