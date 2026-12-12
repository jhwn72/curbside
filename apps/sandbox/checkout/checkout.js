(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // Line item from ?bundle=1|3|6. The total never includes the add-on.
  var BUNDLES = {
    '1': { label: '1 Bottle', price: 39.95, compare: 79.95 },
    '3': { label: '3 Bottles', price: 104.85, compare: 239.85 },
    '6': { label: '6 Bottles + 2 Free E-Books', price: 179.70, compare: 479.70 }
  };
  var key = new URLSearchParams(location.search).get('bundle');
  var b = BUNDLES[key] || BUNDLES['1'];
  var money = function (n) { return '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  $('#LiVariant').textContent = b.label;
  $('#LiPrice').textContent = money(b.price);
  $('#LiCompare').textContent = money(b.compare);
  $('#Subtotal').textContent = money(b.price);
  $('#Total').textContent = money(b.price);
  $('#SavingsAmt').textContent = money(b.compare - b.price);
  document.title = 'Checkout - CerebraVive';

  // Toast for things that don't exist in the demo.
  var toast = $('#Toast'), tt;
  function showToast(msg) {
    toast.textContent = msg; toast.classList.add('is-on');
    clearTimeout(tt); tt = setTimeout(function () { toast.classList.remove('is-on'); }, 2200);
  }
  $$('.js-na').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); showToast('Not available in this demo.'); }); });
  $$('.js-x').forEach(function (a) { a.addEventListener('click', function () { showToast(a.getAttribute('aria-label') + ' is not available in this demo.'); }); });
  $('.js-notnow').addEventListener('click', function (e) { e.target.closest('._remember').hidden = true; });

  // Floating labels.
  function syncFilled(input) {
    var f = input.closest('._fld');
    if (f && input.tagName === 'INPUT') f.classList.toggle('is-filled', input.value !== '');
  }
  $$('._fld input').forEach(function (i) {
    syncFilled(i);
    i.addEventListener('input', function () { syncFilled(i); clearErr(i); });
  });

  // Card formatting.
  var num = $('#number'), exp = $('#expiry'), cvv = $('#verification_value');
  num.addEventListener('input', function () {
    var d = num.value.replace(/\D/g, '').slice(0, 19);
    num.value = d.replace(/(\d{4})(?=\d)/g, '$1 ');
    syncFilled(num);
  });
  exp.addEventListener('input', function (e) {
    var d = exp.value.replace(/\D/g, '').slice(0, 4);
    if (e.inputType === 'deleteContentBackward') { exp.value = exp.value.replace(/\s\/\s?$/, ''); syncFilled(exp); return; }
    exp.value = d.length >= 2 ? d.slice(0, 2) + ' / ' + d.slice(2) : d;
    syncFilled(exp);
  });
  cvv.addEventListener('input', function () { cvv.value = cvv.value.replace(/\D/g, '').slice(0, 4); syncFilled(cvv); });

  // Payment method radio cards.
  $$('input[name="payment_method"]').forEach(function (r) {
    r.addEventListener('change', function () {
      $$('#PayGroup ._ropt').forEach(function (o) { o.classList.remove('is-on'); });
      r.closest('._ropt').classList.add('is-on');
      $('#CardPane').hidden = r.value !== 'card';
    });
  });

  // Errors.
  var ERR_ICON = '<svg viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="6.3" stroke="currentColor" stroke-width="1.2"/><path d="M7 3.8v4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="7" cy="10.2" r=".8" fill="currentColor"/></svg>';
  function errHost(input) {
    var stack = input.closest('._stack');
    if (!stack) return input.closest('._fld');
    var host = stack.nextElementSibling;
    if (!host || !host.classList.contains('_stack-errs')) {
      host = document.createElement('div'); host.className = '_stack-errs';
      stack.parentNode.insertBefore(host, stack.nextSibling);
    }
    return host;
  }
  function setErr(input, msg) {
    var f = input.closest('._fld');
    f.classList.add('has-err');
    input.setAttribute('aria-invalid', 'true');
    var id = input.id + '-error';
    var e = document.getElementById(id);
    if (!e) { e = document.createElement('div'); e.className = '_err'; e.id = id; errHost(input).appendChild(e); }
    e.innerHTML = ERR_ICON + '<span></span>';
    e.lastChild.textContent = msg;
    input.setAttribute('aria-describedby', id);
  }
  function clearErr(input) {
    var f = input.closest('._fld');
    if (!f || !f.classList.contains('has-err')) return;
    f.classList.remove('has-err');
    input.removeAttribute('aria-invalid');
    var e = document.getElementById(input.id + '-error'); if (e) e.remove();
  }

  function validate() {
    var bad = [];
    var email = $('#email');
    if (!email.value.trim()) { setErr(email, 'Enter an email'); bad.push(email); }
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) { setErr(email, 'Enter a valid email'); bad.push(email); }
    $$('#Form0 [data-req]').forEach(function (i) {
      if (i.closest('[hidden]')) return;
      var v = i.value.trim();
      if (!v) { setErr(i, i.dataset.req); bad.push(i); }
    });
    if (!$('#CardPane').hidden) {
      var digits = num.value.replace(/\D/g, '');
      if (digits && (digits.length < 13)) { setErr(num, 'Enter a valid card number'); bad.push(num); }
      var m = exp.value.match(/^(\d{2}) \/ (\d{2})$/);
      if (exp.value && (!m || +m[1] < 1 || +m[1] > 12)) { setErr(exp, 'Enter a valid expiration date'); bad.push(exp); }
      if (cvv.value && cvv.value.length < 3) { setErr(cvv, 'Enter the CVV or security code on your card'); bad.push(cvv); }
    }
    return bad;
  }

  // Pay now: validate, fake processing, then an in-page thank-you. No network requests.
  var form = $('#Form0'), pay = $('#checkout-pay-button');
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var bad = validate();
    if (bad.length) {
      bad[0].focus({ preventScroll: true });
      bad[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    pay.setAttribute('aria-busy', 'true');
    pay.innerHTML = '<span class="_spin" aria-hidden="true"></span><span class="vh">Processing</span>';
    setTimeout(showThankYou, 1400);
  });

  function showThankYou() {
    var first = $('#firstName').value.trim() || 'Linda';
    var last = $('#lastName').value.trim();
    $('#TyName').textContent = 'Thank you, ' + first + '!';
    $('#TyEmail').textContent = $('#email').value.trim();
    var method = $('input[name="payment_method"]:checked').value;
    var payText;
    if (method === 'card') {
      var d = num.value.replace(/\D/g, '');
      payText = 'Card ending with ' + d.slice(-4) + ' - ' + money(b.price);
    } else {
      payText = { quickpay: 'QuickPay', payfast: 'PayFast', wallet: 'Wallet Pay' }[method] + ' - ' + money(b.price);
    }
    $('#TyPay').textContent = payText;
    var addr = [first + ' ' + last, $('#address1').value.trim() + ($('#address2').value.trim() ? ', ' + $('#address2').value.trim() : ''),
      $('#city').value.trim() + ' ' + $('#zone').value + ' ' + $('#postalCode').value.trim(), $('#countryCode').selectedOptions[0].textContent];
    [$('#TyShip'), $('#TyBill')].forEach(function (p) {
      p.textContent = '';
      addr.forEach(function (line, i) { if (i) p.appendChild(document.createElement('br')); p.appendChild(document.createTextNode(line)); });
    });
    form.hidden = true;
    $('#ThankYou').hidden = false;
    document.title = 'Thank you, ' + first + '! - CerebraVive';
    window.scrollTo(0, 0);
    try { history.replaceState(null, '', location.pathname + location.search + '#thank-you'); } catch (e) { /* ignore */ }
  }

  // Discount code: Apply turns on once typed; any code is invalid.
  var dIn = $('#ReductionsInput0'), apply = $('#ApplyBtn'), dErr = $('#DiscountErr');
  dIn.addEventListener('input', function () {
    var on = dIn.value.trim() !== '';
    apply.classList.toggle('is-on', on);
    apply.setAttribute('aria-disabled', on ? 'false' : 'true');
    dErr.hidden = true; dIn.closest('._fld').classList.remove('has-err');
  });
  $('#DiscountForm').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!dIn.value.trim()) return;
    apply.textContent = '';
    apply.innerHTML = '<span class="_spin" style="border-color:rgba(255,255,255,.35);border-top-color:#fff;width:16px;height:16px;display:inline-block"></span>';
    setTimeout(function () {
      apply.textContent = 'Apply';
      dErr.hidden = false;
      dIn.closest('._fld').classList.add('has-err');
    }, 600);
  });
})();
