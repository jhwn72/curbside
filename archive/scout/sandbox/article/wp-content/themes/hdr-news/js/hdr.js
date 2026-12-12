/* HDR News theme scripts */
(function () {
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }

  // Date line: always "today", like the real ones.
  var d = new Date();
  var today = document.getElementById('hdr-today');
  if (today) today.textContent = DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  each('.js-today-short', function (el) { el.textContent = MONTHS[d.getMonth()] + ' ' + d.getDate(); });
  each('.js-year', function (el) { el.textContent = d.getFullYear(); });

  // Discount countdown: starts at 10:00 on every load, never persisted.
  var end = Date.now() + 10 * 60 * 1000;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function tick() {
    var left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    var txt = pad(Math.floor(left / 60)) + ':' + pad(left % 60);
    each('.js-countdown', function (el) { if (el.textContent !== txt) el.textContent = txt; });
    if (left === 0) clearInterval(timer);
  }
  var timer = setInterval(tick, 250);

  // Dead links: show a small toast instead of navigating.
  var toast = document.querySelector('.hdr-toast');
  var hideTimer;
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="#"]');
    if (!a) return;
    e.preventDefault();
    if (!toast) return;
    toast.hidden = false;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { toast.hidden = true; }, 2200);
  });

  // Forms never submit anywhere.
  each('form', function (f) {
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var ok = f.parentNode.querySelector('.nl-ok');
      if (ok) { ok.hidden = false; f.hidden = true; }
    });
  });
})();
