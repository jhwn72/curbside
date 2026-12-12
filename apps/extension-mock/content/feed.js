/* Scout UI mock: the feed (Board 2) plus click interception (Board 1).
   Detection works on the realistic DOM only (no data-sb):
   - posts are div[aria-posinset]
   - an ad is a post whose aria-labelledby resolves to "Ad" / "Sponsored"
   - outbound links are /l.php?u=<encoded URL>; Scout decodes u and looks up the destination
   - more posts load on scroll, so a MutationObserver re-scans */
var Scout = (globalThis.Scout = globalThis.Scout || {});

(function (S) {
  if (S.feed) return;

  var seen = new WeakMap();     // post -> 'skip' | flag record
  var flags = [];               // flagged posts, in order
  var io;

  function labelText(el) {
    var ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/);
    return ids.map(function (id) { var n = id && document.getElementById(id); return n ? n.textContent.trim() : ''; }).join(' ').trim();
  }
  // Returns true / false, or null if the label isn't in the DOM yet (try again later).
  function isAd(post) {
    var labelled = post.querySelectorAll('[aria-labelledby]');
    var pending = false;
    for (var i = 0; i < labelled.length; i++) {
      var t = labelText(labelled[i]);
      if (!t) { pending = true; continue; }
      if (/^(ad|sponsored)$/i.test(t)) return true;
    }
    return pending ? null : false;
  }
  function decode(href) {
    try {
      var u = new URL(href, location.href);
      if (/\/l\.php\/?$/.test(u.pathname) && u.searchParams.get('u')) return new URL(u.searchParams.get('u'));
      return u;
    } catch (e) { return null; }
  }
  function destinationOf(post) {
    var links = post.querySelectorAll('a[href*="l.php"]');
    for (var i = 0; i < links.length; i++) { var d = decode(links[i].getAttribute('href')); if (d) return d; }
    return null;
  }

  function scan() {
    var posts = document.querySelectorAll('div[aria-posinset]');
    posts.forEach(function (post) {
      if (seen.has(post)) return;
      var ad = isAd(post);
      if (ad === null) return;               // label not ready, retry on next mutation
      if (!ad) { seen.set(post, 'skip'); return; }
      var dest = destinationOf(post);
      var finding = dest && S.DATA.destinations[dest.pathname];
      if (!finding || finding.level === 'ok') { seen.set(post, 'skip'); return; }
      flag(post, finding, dest);
    });
  }

  function flag(post, finding, dest) {
    var advertiser = (post.querySelector('[aria-label]') || {}).getAttribute ? post.querySelector('[aria-label]').getAttribute('aria-label') : '';
    var rec = { post: post, finding: finding, dest: dest, advertiser: advertiser };
    seen.set(post, rec);
    flags.push(rec);

    if (getComputedStyle(post).position === 'static') post.style.position = 'relative';
    var h = S.mount('feed-mark', 'position:absolute;inset:-4px;z-index:3;pointer-events:none;display:block;', post);
    rec.h = h;
    var mark = S.el('<div class="mark">' +
      '<span class="glow"></span>' +
      '<svg class="outline" aria-hidden="true"><rect x="1.5" y="1.5" rx="11" pathLength="2000"></rect></svg>' +
      '<button type="button" class="badge gel" aria-expanded="false" aria-haspopup="dialog">' + S.ring(22) + 'Worth a closer look</button>' +
      '</div>');
    h.root.appendChild(mark);
    rec.mark = mark;

    var rect = mark.querySelector('rect');
    var badge = mark.querySelector('.badge');
    function size() {
      var w = h.host.offsetWidth, ht = h.host.offsetHeight;
      rect.setAttribute('width', Math.max(0, w - 3)); rect.setAttribute('height', Math.max(0, ht - 3));
      // Sit just left of the post's own "..." and "x" buttons.
      var actions = post.querySelector('[aria-label="Actions for this post"]');
      var pr = post.getBoundingClientRect();
      var right = actions ? Math.round(pr.right - actions.getBoundingClientRect().left) + 8 + 4 : 100;
      badge.style.right = right + 'px';
      rec.right = right;
    }
    rec.size = size;
    size();
    if (window.ResizeObserver) new ResizeObserver(size).observe(h.host);

    badge.addEventListener('click', function () { openMini(rec); });

    // Draw the outline once, when the ad scrolls into view.
    if (!io) io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var r = flags.filter(function (x) { return x.post === en.target; })[0];
        if (r) { r.size(); r.mark.classList.add('drawn'); }
        io.unobserve(en.target);
      });
    }, { threshold: 0.25 });
    io.observe(post);
    report();
  }

  function openMini(rec) {
    var mark = rec.mark, badge = mark.querySelector('.badge');
    if (mark.querySelector('.mini')) return;
    badge.hidden = true;
    var f = rec.finding;
    var mini = S.el('<div class="mini" role="dialog" aria-labelledby="scout-mini-title">' +
      '<span class="brand" style="font-size:var(--f16);gap:10px">' + S.ring(26) + 'Scout</span>' +
      '<h3 id="scout-mini-title" class="rise">This ad is worth a closer look</h3>' +
      f.mini.map(function (l, i) { return '<span class="ln rise" style="animation-delay:' + (0.08 * (i + 1)) + 's">' + S.md(l) + '</span>'; }).join('') +
      '<span class="hint rise" style="animation-delay:.24s">Scout already checked the link, so you can see everything before you click.</span>' +
      '<div class="row"><button type="button" class="ink-btn gel see">See what Scout found</button><button type="button" class="sub-btn gel close">Close</button></div>' +
      '</div>');
    mini.style.right = rec.right + 'px';
    mark.appendChild(mini);
    var untrap = S.trap(mini, close);
    function close() {
      untrap(); mini.remove(); badge.hidden = false;
      badge.setAttribute('aria-expanded', 'false'); badge.focus({ preventScroll: true });
    }
    mini.querySelector('.close').addEventListener('click', close);
    mini.querySelector('.see').addEventListener('click', function (e) {
      var link = rec.post.querySelector('a[href*="l.php"]');
      warn(rec, link, e.currentTarget, badge);
      // The warning takes over from the mini card.
      untrap(); mini.remove(); badge.hidden = false; badge.setAttribute('aria-expanded', 'false');
    });
    badge.setAttribute('aria-expanded', 'true');
    setTimeout(function () { mini.querySelector('.see').focus({ preventScroll: true }); }, 30);
  }

  function warn(rec, link, origin, returnFocus) {
    var href = link ? link.href : rec.dest.href;
    S.openWarning({
      finding: rec.finding,
      origin: origin || link,
      returnFocus: returnFocus || link,
      onContinue: function () {
        var w = window.open(href, '_blank');
        if (w) w.opener = null; else location.href = href;
        S.toast('Opening the page', 'Scout will keep an eye on it.', 'bottom');
      }
    });
  }

  // Intercept outbound clicks on flagged ads (capture phase, before the page sees them).
  function onClick(e) {
    if (e.button !== undefined && e.button > 1) return;
    var path = e.composedPath ? e.composedPath() : [];
    if (path.some(function (n) { return n.tagName === 'SCOUT-UI'; })) return;
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var post = a.closest('div[aria-posinset]');
    var rec = post && seen.get(post);
    if (!rec || rec === 'skip') return;
    if (!/l\.php/.test(a.getAttribute('href'))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    warn(rec, a, a);
  }

  function report() {
    var n = flags.length;
    var st = Object.assign({}, S.DATA.pages.feed.status);
    if (n) st.title = n === 1 ? '1 ad here is worth a closer look' : n + ' ads here are worth a closer look';
    st.count = n;
    S.report(st);
  }

  S.feed = function () {
    window.addEventListener('click', onClick, true);
    window.addEventListener('auxclick', onClick, true);
    scan();
    var pending = false;
    new MutationObserver(function () {
      if (pending) return; pending = true;
      requestAnimationFrame(function () { pending = false; scan(); });
    }).observe(document.body, { childList: true, subtree: true });
    report();
  };
  S.feedFlags = function () { return flags; };
})(Scout);
