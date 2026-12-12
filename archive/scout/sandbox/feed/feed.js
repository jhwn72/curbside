/* Scout sandbox: Facebook-style News Feed (December 2026 desktop layout).
   Everything here is invented except the Facebook UI chrome itself.
   Source uses readable class names; at runtime they are mapped to
   Facebook-style atomic names (x1abc23d) so the DOM looks like the real one. */
(function () {
  'use strict';

  var IMG = '/shared/img/';
  var ORIGIN = location.origin;

  /* ---------- class name obfuscation ---------- */
  function fnv(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function hx(n) { var a = fnv(n).toString(36) + fnv(n + '~').toString(36); return 'x' + (fnv(n) % 9 + 1) + a.slice(0, 6); }
  var FILL = ['x1i10hfl', 'xjbqb8w', 'x6umtig', 'x1b1mbwd', 'xaqea5y', 'xav7gou', 'x9f619', 'x1ypdohk', 'xt0psk2', 'xe8uvvx', 'xdj266r', 'x11i5rnm', 'xat24cr', 'x1mh8g0r', 'xexx8yu', 'x4uap5', 'x18d9i69', 'xkhd6sd', 'x16tdsg8', 'x1hl2dhg', 'xggy1nq', 'x1a2a7pz', 'x1heor9g', 'xt0b8zv', 'x1lliihq', 'x1n2onr6', 'x78zum5', 'xdt5ytf', 'x1iyjqo2', 'x2lwn1j'];
  function C(names) {
    var out = [];
    names.split(' ').forEach(function (n) {
      if (!n) return;
      out.push(hx(n));
      var f = fnv(n + '!');
      out.push(FILL[f % FILL.length]);
      if (f % 3 === 0) out.push(FILL[(f >> 5) % FILL.length]);
    });
    return 'class="' + out.join(' ') + '"';
  }
  function Q(name) { return '.' + hx(name); }

  /* ---------- random helpers (new values every load, like the real page) ---------- */
  function rnd(n, chars) { chars = chars || 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'; var s = ''; for (var i = 0; i < n; i++) s += chars[Math.floor(Math.random() * chars.length)]; return s; }
  var usedIds = {};
  function rid() { var id; do { id = '_r_' + Math.floor(Math.random() * 46655 + 36).toString(36) + '_'; } while (usedIds[id]); usedIds[id] = 1; return id; }
  function cft() { return 'AZ' + rnd(70 + Math.floor(Math.random() * 60)); }
  function shim(path) {
    return '/l.php?u=' + encodeURIComponent(ORIGIN + path) + '&amp;h=AT' + rnd(40 + Math.floor(Math.random() * 21)) + '&amp;__cft__[0]=' + cft() + '&amp;__tn__=-UK-R';
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ---------- icons (inline SVG, shapes measured from the real top bar) ---------- */
  var I = {
    logo: '<svg viewBox="0 0 36 36" height="40" width="40" style="color:#0866FF"><path fill="currentColor" d="M20.2 35.9C29.1 34.8 36 27.2 36 18c0-9.9-8.1-18-18-18S0 8.1 0 18c0 8.4 5.8 15.5 13.7 17.5L14 34h5.5l.7 1.9Z"></path><path fill="#fff" d="M13.7 35.5v-12H9.9V18h3.7v-2.4c0-6.1 2.8-9 8.8-9 1.1 0 3.1.2 3.9.4v5c-.4 0-1.2-.1-2.1-.1-3 0-4.1 1.1-4.1 4V18h5.9l-1 5.5h-4.9v12.4a18.2 18.2 0 0 1-6.5-.4Z"></path></svg>',
    search: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M10.7 2.3a6 6 0 1 1-8.5 8.5 6 6 0 0 1 8.5-8.5zm-1.1 1.1a4.5 4.5 0 1 0-6.4 6.4 4.5 4.5 0 0 0 6.4-6.4z"></path><path d="m13.5 15.1-3.6-4.2c-.6-.7.4-1.7 1.1-1.1l4.2 3.6c.1.1.1.1.2.2.2.4.2 1-.2 1.4l-.1.1c-.5.4-1 .4-1.4.2a1.2 1.2 0 0 1-.2-.2z"></path><path d="M10.4 8.8a2.9 2.9 0 0 0-.2.4c-.2.4-.2.8-.2 1.3.1.4.2.8.5 1.1l.9-.9a.4.4 0 0 1-.1-.2c0-.2 0-.4.1-.6l.1-.2z"></path></svg>',
    homeOn: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M9.5 1.3C10.3.8 11.1.5 12 .5c.9 0 1.7.3 2.5.8.8.5 1.7 1.1 2.8 2l2.2 1.7c1.4 1 2.4 1.8 2.9 2.8.5 1.1.5 2.3.5 4v4.3c0 1.4 0 2.5-.1 3.4-.1.9-.4 1.7-1.1 2.4-.7.7-1.5.9-2.4 1.1-.9.1-2 .1-3.4.1H7.9c-1.4 0-2.5 0-3.4-.1-.9-.1-1.7-.4-2.4-1.1-.7-.7-.9-1.5-1.1-2.4C1 18.5 1 17.4 1 16.1v-4.3c0-1.7 0-2.9.5-4 .5-1.1 1.5-1.8 2.9-2.8L6.7 3.3c1.1-.8 2-1.5 2.8-2zM10.5 13A1.5 1.5 0 0 0 9 14.5V21h6v-6.5a1.5 1.5 0 0 0-1.5-1.5h-3z"></path></svg>',
    friends: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12.5 5a4 4 0 1 1 8 0 4 4 0 0 1-8 0zm4-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-9 2.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm-2 4a2 2 0 1 1 4 0 2 2 0 0 1-4 0zM5.5 15a5 5 0 0 0-5 5 3 3 0 0 0 3 3h8a3 3 0 0 0 3-3 5 5 0 0 0-5-5h-4zm-3 5a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3 1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1zm12-9.5a5 5 0 0 0-.4 0 1 1 0 0 0 .1 2h4.2a3 3 0 0 1 3 3 1 1 0 0 1-1 1h-3.4a1 1 0 1 0 0 2h3.4a3 3 0 0 0 3-3 5 5 0 0 0-5-5h-3.9z"></path></svg>',
    video: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M11 12.1A1 1 0 0 0 9.5 13v4a1 1 0 0 0 1.5.9l3.5-2a1 1 0 0 0 0-1.7l-3.5-2z"></path><path d="M12.1 1H12C9.6 1 7.8 1 6.4 1.2c-1.5.2-2.7.6-3.6 1.6-.9.9-1.4 2.1-1.6 3.6C1 7.8 1 9.6 1 11.9v.1c0 2.3 0 4.1.2 5.5.2 1.5.6 2.7 1.6 3.6.9.9 2.1 1.4 3.6 1.6C7.8 23 9.6 23 11.9 23h.1c2.3 0 4.1 0 5.5-.2 1.5-.2 2.7-.6 3.6-1.6.9-.9 1.4-2.1 1.6-3.6.2-1.4.2-3.3.2-5.5v-.1c0-2.3 0-4.1-.2-5.5-.2-1.5-.6-2.7-1.6-3.6-.9-.9-2.1-1.4-3.6-1.6C16.2 1 14.4 1 12.1 1zM4.2 4.2c.5-.5 1.2-.8 2.5-1l.2 0L8.1 7H3.1c0-.1 0-.2 0-.4.2-1.3.5-2 1-2.5zM10.2 7 8.9 3C9.8 3 10.8 3 12 3c.6 0 1.2 0 1.8 0L15.1 7h-4.9zm6.3 2h4.5c0 .9 0 1.8 0 3 0 2.4 0 4.1-.2 5.4-.2 1.3-.5 2-1 2.5-.5.5-1.2.8-2.5 1-1.3.2-3 .2-5.4.2s-4.1 0-5.4-.2c-1.3-.2-2-.5-2.5-1-.5-.5-.8-1.2-1-2.5C3 16.1 3 14.4 3 12c0-1.2 0-2.1 0-3h13.5zm.7-2-1.3-3.9c.5 0 1 .1 1.4.1 1.3.2 2 .5 2.5 1 .5.5.8 1.2 1 2.5 0 .1 0 .2 0 .4h-3.6z"></path></svg>',
    market: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M1.6 3.2A3.1 3.1 0 0 1 4.6 1h14.8c1.4 0 2.6.9 3 2.2l.8 2.7a6.5 6.5 0 0 1 .3 1.9A5.2 5.2 0 0 1 22 11.5v4.6c0 1.4 0 2.5-.1 3.4-.1.9-.4 1.7-1.1 2.4-.7.7-1.5.9-2.4 1.1-.9.1-2 .1-3.4.1H8.9c-1.4 0-2.5 0-3.4-.1-.9-.1-1.7-.4-2.4-1.1-.7-.7-.9-1.5-1.1-2.4-.1-.9-.1-2-.1-3.4V11.5A5.2 5.2 0 0 1 .5 7.8c0-.6.1-1.3.3-1.9l.8-2.7zM10 21h4v-3.5a.5.5 0 0 0-.5-.5h-3a.5.5 0 0 0-.5.5V21zm6 0c.9 0 1.6 0 2.2-.1.7-.1 1-.3 1.3-.5.2-.2.4-.6.5-1.3.1-.7.1-1.7.1-3.2v-3.3a5.2 5.2 0 0 1-1.7.3 5.2 5.2 0 0 1-3.1-1.1A5.2 5.2 0 0 1 12 13a5.2 5.2 0 0 1-3.1-1.1A5.2 5.2 0 0 1 5.7 13a5.2 5.2 0 0 1-1.7-.3V16c0 1.4 0 2.4.1 3.2.1.7.3 1 .5 1.3.2.2.6.4 1.3.5.6.1 1.2.1 2.2.1v-3.6a2.5 2.5 0 0 1 2.5-2.5h3a2.5 2.5 0 0 1 2.5 2.5V21zM4.6 3c-.5 0-.9.3-1.1.8l-.8 2.7A4.5 4.5 0 0 0 2.5 7.8a3.2 3.2 0 0 0 5.6 2.1 1 1 0 0 1 1.5 0A3.2 3.2 0 0 0 12 11a3.2 3.2 0 0 0 2.4-1.1 1 1 0 0 1 1.5 0A3.2 3.2 0 0 0 21.5 7.8c0-.4-.1-.9-.2-1.3l-.8-2.7A1.1 1.1 0 0 0 19.4 3H4.6z"></path></svg>',
    gaming: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 8a1 1 0 0 1 1 1v2h2a1 1 0 1 1 0 2H9v2a1 1 0 1 1-2 0v-2H5a1 1 0 1 1 0-2h2V9a1 1 0 0 1 1-1zm8 2a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0zm-2 4a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0z"></path><path d="M.5 11a7 7 0 0 1 7-7h9a7 7 0 0 1 7 7v2a7 7 0 0 1-7 7h-9a7 7 0 0 1-7-7v-2zm7-5a5 5 0 0 0-5 5v2a5 5 0 0 0 5 5h9a5 5 0 0 0 5-5v-2a5 5 0 0 0-5-5h-9z"></path></svg>',
    menu: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M18.5 1A1.5 1.5 0 0 0 17 2.5v3A1.5 1.5 0 0 0 18.5 7h3A1.5 1.5 0 0 0 23 5.5v-3A1.5 1.5 0 0 0 21.5 1h-3zm0 8a1.5 1.5 0 0 0-1.5 1.5v3a1.5 1.5 0 0 0 1.5 1.5h3a1.5 1.5 0 0 0 1.5-1.5v-3A1.5 1.5 0 0 0 21.5 9h-3zm-16 8A1.5 1.5 0 0 0 1 18.5v3A1.5 1.5 0 0 0 2.5 23h3A1.5 1.5 0 0 0 7 21.5v-3A1.5 1.5 0 0 0 5.5 17h-3zm8 0A1.5 1.5 0 0 0 9 18.5v3a1.5 1.5 0 0 0 1.5 1.5h3a1.5 1.5 0 0 0 1.5-1.5v-3a1.5 1.5 0 0 0-1.5-1.5h-3zm8 0a1.5 1.5 0 0 0-1.5 1.5v3a1.5 1.5 0 0 0 1.5 1.5h3a1.5 1.5 0 0 0 1.5-1.5v-3a1.5 1.5 0 0 0-1.5-1.5h-3zm-16-8A1.5 1.5 0 0 0 1 10.5v3A1.5 1.5 0 0 0 2.5 15h3A1.5 1.5 0 0 0 7 13.5v-3A1.5 1.5 0 0 0 5.5 9h-3zm0-8A1.5 1.5 0 0 0 1 2.5v3A1.5 1.5 0 0 0 2.5 7h3A1.5 1.5 0 0 0 7 5.5v-3A1.5 1.5 0 0 0 5.5 1h-3zm8 0A1.5 1.5 0 0 0 9 2.5v3A1.5 1.5 0 0 0 10.5 7h3A1.5 1.5 0 0 0 15 5.5v-3A1.5 1.5 0 0 0 13.5 1h-3zm0 8A1.5 1.5 0 0 0 9 10.5v3a1.5 1.5 0 0 0 1.5 1.5h3a1.5 1.5 0 0 0 1.5-1.5v-3A1.5 1.5 0 0 0 13.5 9h-3z"></path></svg>',
    messenger: '<svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor"><path fill-rule="evenodd" d="M.5 8a7.5 7.5 0 1 1 4 6.6.3.3 0 0 0-.2 0l-2.2.5A1 1 0 0 1 .9 13.9l.5-2.2a.3.3 0 0 0 0-.2A7.5 7.5 0 0 1 .5 8zm11.4-.9a.6.6 0 0 0-.8-.8L9.3 7.8 7.3 6.3a1 1 0 0 0-1.4.2L4.1 8.9a.6.6 0 0 0 .8.8l1.9-1.4 2 1.4a1 1 0 0 0 1.4-.2l1.7-2.4z"></path></svg>',
    bell: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3 9.5a9 9 0 1 1 18 0v2.9c0 1.7.5 3.3 1.4 4.8a1.5 1.5 0 0 1-1.3 2.3h-4.6a4.5 4.5 0 0 1-8.9 0H2.9a1.5 1.5 0 0 1-1.3-2.3A9 9 0 0 0 3 12.4V9.5zm6.5 10a2.5 2.5 0 0 0 4.9 0H9.5z"></path></svg>',
    chevDown: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor"><path d="M4.7 5.3a1 1 0 0 0-1.4 1.4l4 4a1 1 0 0 0 1.4 0l4-4a1 1 0 0 0-1.4-1.4L8 8.6 4.7 5.3z"></path></svg>',
    chevDown20: '<svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor"><path d="M4.7 5.3a1 1 0 0 0-1.4 1.4l4 4a1 1 0 0 0 1.4 0l4-4a1 1 0 0 0-1.4-1.4L8 8.6 4.7 5.3z"></path></svg>',
    chevRight: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M7.8 4.2a1 1 0 0 0 0 1.4l4.4 4.4-4.4 4.4a1 1 0 1 0 1.4 1.4l5.1-5.1a1 1 0 0 0 0-1.4L9.2 4.2a1 1 0 0 0-1.4 0z"></path></svg>',
    dots: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M12 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0m6 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0M6 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0"></path></svg>',
    dots16: '<svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor"><path d="M12 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0m6 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0M6 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0"></path></svg>',
    close: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M15.54 3.04a1 1 0 1 1 1.41 1.41L11.41 10l5.54 5.54a1 1 0 0 1-1.41 1.42L10 11.41l-5.54 5.54a1 1 0 0 1-1.41-1.42L8.59 10 3.04 4.46a1 1 0 1 1 1.41-1.41L10 8.59l5.54-5.54z"></path></svg>',
    globe: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" title="Shared with Public"><title>Shared with Public</title><path d="M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0zm5.9 7h-2.3a12.6 12.6 0 0 0-1.1-4.6A6 6 0 0 1 13.9 7zM8 14c-.6 0-1.8-1.9-2-5h4c-.2 3.1-1.4 5-2 5zM6 7c.2-3.1 1.4-5 2-5s1.8 1.9 2 5H6zM5.5 2.4A12.6 12.6 0 0 0 4.4 7H2.1a6 6 0 0 1 3.4-4.6zM2.1 9h2.3c.1 1.7.5 3.3 1.1 4.6A6 6 0 0 1 2.1 9zm8.4 4.6c.6-1.3 1-2.9 1.1-4.6h2.3a6 6 0 0 1-3.4 4.6z"></path></svg>',
    friendsAud: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" title="Shared with Friends"><title>Shared with Friends</title><path d="M5.5 2a2.75 2.75 0 1 1 0 5.5 2.75 2.75 0 0 1 0-5.5zm5.5 1a2.25 2.25 0 1 1 0 4.5A2.25 2.25 0 0 1 11 3zM5.5 8.5c2.5 0 4.5 1.6 4.5 3.6v1.2c0 .4-.3.7-.7.7H1.7c-.4 0-.7-.3-.7-.7v-1.2c0-2 2-3.6 4.5-3.6zm5.5.3c2.2 0 4 1.3 4 3.1v1.4c0 .4-.3.7-.7.7h-2.9c.1-.2.1-.4.1-.7v-1.2c0-1.3-.6-2.4-1.5-3.3h1z"></path></svg>',
    like: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round"><path d="M6.2 8.6v8.6H3.4c-.6 0-1-.4-1-1V9.6c0-.6.4-1 1-1h2.8z"></path><path d="M6.2 8.6 9.6 2.9c.3-.5.9-.8 1.5-.6 1.1.3 1.7 1.4 1.4 2.5l-.8 2.9h4.4c1.2 0 2.1 1.1 1.8 2.3l-1.4 5.7c-.2.9-1 1.5-1.9 1.5H6.2"></path></svg>',
    likeOn: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M2.4 9.6c0-.6.4-1 1-1h2.8v8.6H3.4c-.6 0-1-.4-1-1V9.6zM7.6 17.2V8.3l2.9-4.9c.3-.6 1-.9 1.7-.7 1.2.4 1.9 1.6 1.6 2.8l-.6 2.4h3.6c1.3 0 2.3 1.2 2 2.5l-1.3 5.4c-.2 1-1.1 1.6-2.1 1.6H7.6z"></path></svg>',
    comment: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"><path d="M10 2.3c4.4 0 7.8 3.3 7.8 7.5s-3.4 7.5-7.8 7.5c-1.2 0-2.3-.2-3.3-.6l-3.6 1 .9-3.1a7.2 7.2 0 0 1-1.8-4.8c0-4.2 3.4-7.5 7.8-7.5z"></path></svg>',
    share: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"><path d="M11.2 3.1 17.9 9.6l-6.7 6.5v-3.8c-4.2 0-6.9 1.2-9 4.4.6-4.6 3.1-8 9-8.6V3.1z"></path></svg>',
    star: '<svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor"><path d="M10 1.8c.3 0 .6.2.7.5l2 4.3 4.6.6c.6.1.9.9.4 1.3l-3.4 3.2.9 4.6c.1.6-.6 1.1-1.1.8L10 14.9l-4.1 2.2c-.5.3-1.2-.2-1.1-.8l.9-4.6L2.3 8.5c-.5-.4-.2-1.2.4-1.3l4.6-.6 2-4.3c.1-.3.4-.5.7-.5z"></path></svg>',
    compose: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M16.6 1.6a2.4 2.4 0 0 1 3.4 3.4l-7.4 7.4c-.4.4-.9.7-1.5.8l-2.6.5a.8.8 0 0 1-.9-.9l.5-2.6c.1-.6.4-1.1.8-1.5l7.7-7.1zM4.5 3h6.2a1 1 0 1 1 0 2H4.5c-.8 0-1.5.7-1.5 1.5v9c0 .8.7 1.5 1.5 1.5h9c.8 0 1.5-.7 1.5-1.5V9.3a1 1 0 1 1 2 0v6.2c0 1.9-1.6 3.5-3.5 3.5h-9A3.5 3.5 0 0 1 1 15.5v-9C1 4.6 2.6 3 4.5 3z"></path></svg>',
    searchSm: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor"><path d="M10.7 2.3a6 6 0 1 1-8.5 8.5 6 6 0 0 1 8.5-8.5zm-1.1 1.1a4.5 4.5 0 1 0-6.4 6.4 4.5 4.5 0 0 0 6.4-6.4z"></path><path d="m13.5 15.1-3.6-4.2c-.6-.7.4-1.7 1.1-1.1l4.2 3.6c.6.5.6 1.4 0 1.8-.5.4-1.2.4-1.7-.1z"></path></svg>',
    eyeOff: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M2.3 2.3a1 1 0 0 1 1.4 0l14 14a1 1 0 0 1-1.4 1.4l-2.4-2.4A8.9 8.9 0 0 1 10 16.5c-3.9 0-7-2.6-8.6-5.7a1.8 1.8 0 0 1 0-1.6c.7-1.4 1.7-2.7 3-3.7L2.3 3.7a1 1 0 0 1 0-1.4zm3.5 4.9a7.7 7.7 0 0 0-2.6 2.8c1.3 2.6 3.8 4.5 6.8 4.5 1 0 1.9-.2 2.8-.6l-1.5-1.5a3 3 0 0 1-4-4L5.8 7.2zM10 3.5c3.9 0 7 2.6 8.6 5.7.3.5.3 1.1 0 1.6-.4.8-.9 1.5-1.5 2.2l-1.4-1.4c.4-.5.8-1 1.1-1.6C15.5 7.4 13 5.5 10 5.5c-.5 0-1 .1-1.5.2L6.9 4.1c1-.4 2-.6 3.1-.6z"></path></svg>'
  };

  /* Colorful left-nav glyphs (the real ones are bitmap sprites; drawn here as SVG). */
  var NAV = {
    meta: '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="mga" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0082FB"/><stop offset=".5" stop-color="#A33BE8"/><stop offset="1" stop-color="#E64ACB"/></linearGradient></defs><g fill="url(#mga)"><circle cx="18" cy="6.5" r="3.6"/><circle cx="26.1" cy="9.9" r="3.6"/><circle cx="29.5" cy="18" r="3.6"/><circle cx="26.1" cy="26.1" r="3.6"/><circle cx="18" cy="29.5" r="3.6"/><circle cx="9.9" cy="26.1" r="3.6"/><circle cx="6.5" cy="18" r="3.6"/><circle cx="9.9" cy="9.9" r="3.6"/><circle cx="18" cy="18" r="4.4" opacity=".55"/></g></svg>',
    friends: '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="nfa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5FD3F3"/><stop offset="1" stop-color="#1C9FDE"/></linearGradient><linearGradient id="nfb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4CB2FF"/><stop offset="1" stop-color="#0866FF"/></linearGradient></defs><circle cx="24" cy="11" r="5.3" fill="url(#nfa)"/><path d="M15 30c0-5.6 4-9.3 9-9.3s9 3.7 9 9.3c0 .8-.6 1.4-1.4 1.4H16.4c-.8 0-1.4-.6-1.4-1.4z" fill="url(#nfa)"/><circle cx="12.5" cy="12.5" r="5.8" fill="url(#nfb)"/><path d="M2 31c0-6 4.6-10 10.5-10S23 25 23 31c0 .9-.7 1.6-1.6 1.6H3.6C2.7 32.6 2 31.9 2 31z" fill="url(#nfb)"/></svg>',
    memories: '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="nma" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2ABBA7"/><stop offset="1" stop-color="#0866FF"/></linearGradient></defs><path d="M18 3.5A14.5 14.5 0 1 1 4.2 22.6" fill="none" stroke="url(#nma)" stroke-width="3.4" stroke-linecap="round"/><path d="M3.5 18A14.5 14.5 0 0 1 8 7.5" fill="none" stroke="#2ABBA7" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="1 5"/><path d="M8.4 3.6 8.2 9.4 2.9 8" fill="none" stroke="#2ABBA7" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M18 10v8.6l5.6 3.4" fill="none" stroke="#0866FF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    saved: '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="nsa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C24BE6"/><stop offset="1" stop-color="#8D2BD4"/></linearGradient></defs><path d="M9 4.5C9 3.1 10.1 2 11.5 2h13C25.9 2 27 3.1 27 4.5v27.1c0 1.2-1.4 1.9-2.4 1.2L18 27.6l-6.6 5.2c-1 .7-2.4 0-2.4-1.2V4.5z" fill="url(#nsa)"/></svg>',
    groups: '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="nga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4CB2FF"/><stop offset="1" stop-color="#0866FF"/></linearGradient></defs><circle cx="18" cy="18" r="18" fill="url(#nga)"/><g fill="#fff"><circle cx="18" cy="12.2" r="4"/><path d="M11.4 24.6c0-3.9 3-6.4 6.6-6.4s6.6 2.5 6.6 6.4c0 .6-.5 1.1-1.1 1.1H12.5c-.6 0-1.1-.5-1.1-1.1z"/><circle cx="9.4" cy="15" r="3" opacity=".9"/><path d="M4.4 24.2c0-2.9 2.2-4.9 5-4.9.7 0 1.3.1 1.9.3a7.8 7.8 0 0 0-1.6 4.9v.5H5.3c-.5 0-.9-.3-.9-.8z" opacity=".9"/><circle cx="26.6" cy="15" r="3" opacity=".9"/><path d="M31.6 24.2c0-2.9-2.2-4.9-5-4.9-.7 0-1.3.1-1.9.3a7.8 7.8 0 0 1 1.6 4.9v.5h4.4c.5 0 .9-.3.9-.8z" opacity=".9"/></g></svg>',
    reels: '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="nra" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8A52"/><stop offset=".55" stop-color="#F4385F"/><stop offset="1" stop-color="#E3266E"/></linearGradient></defs><rect x="3" y="3" width="30" height="30" rx="9" fill="url(#nra)"/><path d="M3.6 11.2h28.8" stroke="#fff" stroke-width="1.6" opacity=".85"/><path d="m10.5 3.6 4 7.6M19 3.6l4 7.6" stroke="#fff" stroke-width="1.6" opacity=".85"/><path d="M15 16.2v9.4c0 .8.9 1.3 1.6.9l7.7-4.7c.6-.4.6-1.3 0-1.7l-7.7-4.7c-.7-.4-1.6.1-1.6.8z" fill="#fff"/></svg>',
    market: '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="nka" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3FB7F5"/><stop offset="1" stop-color="#0E8AE0"/></linearGradient><linearGradient id="nkb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1E6FE6"/><stop offset="1" stop-color="#0950C6"/></linearGradient></defs><path d="M5 15h26v15.5c0 1.4-1.1 2.5-2.5 2.5h-21C6.1 33 5 31.9 5 30.5V15z" fill="url(#nka)"/><rect x="14" y="22" width="8" height="11" rx="1.2" fill="#0C5BC7"/><path d="M5.4 4.8C5.7 3.7 6.7 3 7.8 3h20.4c1.1 0 2.1.7 2.4 1.8L33 13c.6 2.8-1.6 5.5-4.5 5.5-1.9 0-3.4-1-4.1-2.6-.8 1.6-2.4 2.6-4.3 2.6h-.2c-.7 0-1.4-.1-1.9-.4-.6.3-1.2.4-1.9.4h-.2c-1.9 0-3.5-1-4.3-2.6-.7 1.6-2.2 2.6-4.1 2.6C4.6 18.5 2.4 15.8 3 13l2.4-8.2z" fill="url(#nkb)"/></svg>',
    feeds: '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="nda" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4CB2FF"/><stop offset="1" stop-color="#0866FF"/></linearGradient></defs><rect x="2" y="5" width="26" height="22" rx="5" fill="url(#nda)"/><path d="M7 11.5h16M7 16.5h8" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="25" cy="24" r="8.5" fill="#fff"/><circle cx="25" cy="24" r="6.6" fill="#0866FF"/><path d="M25 20.4V24l2.4 1.6" stroke="#fff" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  var COMPOSER = {
    live: '<svg viewBox="0 0 24 24" width="24" height="24"><rect x="1" y="5" width="16" height="14" rx="3.5" fill="#F02849"/><path d="m17.5 10.2 4.1-2.5c.6-.4 1.4.1 1.4.8v7c0 .7-.8 1.2-1.4.8l-4.1-2.5v-3.6z" fill="#F02849"/><circle cx="9" cy="12" r="3.6" fill="#fff"/><circle cx="9" cy="12" r="1.8" fill="#F02849"/></svg>',
    photo: '<svg viewBox="0 0 24 24" width="24" height="24"><rect x="5" y="1.5" width="17.5" height="17.5" rx="3.5" fill="#45BD62" opacity=".55"/><rect x="1.5" y="5" width="17.5" height="17.5" rx="3.5" fill="#45BD62"/><circle cx="7" cy="10.5" r="2" fill="#fff"/><path d="m4 20 4.8-5.2c.4-.4 1-.4 1.4 0l1.6 1.7 2.9-3.3c.4-.5 1.1-.5 1.5 0L19 16.4V19c0 1.9-1.6 3.5-3.5 3.5H6c-1 0-1.9-.5-2-1.5z" fill="#fff" opacity=".95"/></svg>',
    feeling: '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="10.5" fill="#F7B928"/><circle cx="12" cy="12" r="8.4" fill="#FFD255" opacity=".35"/><circle cx="8.5" cy="9.6" r="1.5" fill="#fff"/><circle cx="15.5" cy="9.6" r="1.5" fill="#fff"/><path d="M6.9 13.4c.6 2.6 2.6 4.4 5.1 4.4s4.5-1.8 5.1-4.4" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/></svg>'
  };

  var REACT = {
    like: '<svg viewBox="0 0 16 16" width="18" height="18"><defs><linearGradient id="rlA" x1="50%" x2="50%" y1="0%" y2="100%"><stop offset="0%" stop-color="#18AFFF"/><stop offset="100%" stop-color="#0062DF"/></linearGradient></defs><circle cx="8" cy="8" r="8" fill="url(#rlA)"/><path fill="#fff" d="M12.16 7.3c.36.1.6.4.6.78 0 .38-.27.7-.62.78.22.13.36.36.36.63 0 .37-.27.68-.62.76.13.13.2.3.2.5 0 .4-.33.73-.73.73H8.1c-.62 0-1.2-.14-1.74-.38V7.3c.34-.18.7-.68.98-1.18.4-.72.72-1.4.85-2.06.07-.36.36-.58.7-.5.62.15.88.86.7 1.7-.12.5-.33 1.1-.58 1.6h3.3c.43 0 .78.36.78.78 0 .3-.17.55-.43.68l.5-.02zM4.2 7.36h1.2c.25 0 .45.2.45.45v4.27c0 .25-.2.45-.45.45H4.2a.45.45 0 0 1-.45-.45V7.8c0-.24.2-.44.45-.44z"/></svg>',
    love: '<svg viewBox="0 0 16 16" width="18" height="18"><defs><linearGradient id="rhA" x1="50%" x2="50%" y1="0%" y2="100%"><stop offset="0%" stop-color="#FF6680"/><stop offset="100%" stop-color="#E61739"/></linearGradient></defs><circle cx="8" cy="8" r="8" fill="url(#rhA)"/><path fill="#fff" d="M10.47 4.6c-1 0-1.86.6-2.47 1.4-.61-.8-1.47-1.4-2.47-1.4C4.1 4.6 3 5.8 3 7.25c0 2.3 2.4 4 4.6 5.45.24.16.56.16.8 0C10.6 11.25 13 9.55 13 7.25c0-1.45-1.1-2.65-2.53-2.65z"/></svg>',
    haha: '<svg viewBox="0 0 16 16" width="18" height="18"><defs><linearGradient id="rgA" x1="50%" x2="50%" y1="10%" y2="100%"><stop offset="0%" stop-color="#FEEA70"/><stop offset="100%" stop-color="#F69B30"/></linearGradient></defs><circle cx="8" cy="8" r="8" fill="url(#rgA)"/><path fill="#472315" d="M3.6 8.6c-.2-.4.1-.8.5-.8h7.8c.4 0 .7.4.5.8-.7 2-2.4 3.4-4.4 3.4s-3.7-1.4-4.4-3.4z"/><path fill="#F55065" d="M5.4 10.8c.7-.6 1.6-.9 2.6-.9s1.9.3 2.6.9c-.7.7-1.6 1.1-2.6 1.1s-1.9-.4-2.6-1.1z"/><path fill="none" stroke="#472315" stroke-width="1" stroke-linecap="round" d="m3.8 4.6 2.2 1.2-2.2 1.2M12.2 4.6 10 5.8l2.2 1.2"/></svg>',
    wow: '<svg viewBox="0 0 16 16" width="18" height="18"><circle cx="8" cy="8" r="8" fill="url(#rgA)"/><ellipse cx="5.3" cy="6.2" rx="1" ry="1.3" fill="#472315"/><ellipse cx="10.7" cy="6.2" rx="1" ry="1.3" fill="#472315"/><ellipse cx="8" cy="10.9" rx="1.6" ry="2.1" fill="#472315"/><path fill="none" stroke="#472315" stroke-width=".8" stroke-linecap="round" d="M3.9 3.9c.6-.6 1.4-.8 2.2-.6M12.1 3.9c-.6-.6-1.4-.8-2.2-.6"/></svg>',
    sad: '<svg viewBox="0 0 16 16" width="18" height="18"><circle cx="8" cy="8" r="8" fill="url(#rgA)"/><ellipse cx="5.3" cy="7" rx="1" ry="1.2" fill="#472315"/><ellipse cx="10.7" cy="7" rx="1" ry="1.2" fill="#472315"/><path fill="none" stroke="#472315" stroke-width="1" stroke-linecap="round" d="M5.6 12c1.4-1.2 3.4-1.2 4.8 0M3.8 5.2l2.4-.9M12.2 5.2l-2.4-.9"/><path fill="#5EA3F7" d="M11.6 8.6c.5.8.9 1.4.9 1.9a.9.9 0 0 1-1.8 0c0-.5.4-1.1.9-1.9z"/></svg>',
    care: '<svg viewBox="0 0 16 16" width="18" height="18"><defs><linearGradient id="rcA" x1="50%" x2="50%" y1="10%" y2="100%"><stop offset="0%" stop-color="#FEEA70"/><stop offset="100%" stop-color="#F69B30"/></linearGradient></defs><circle cx="8" cy="8" r="8" fill="url(#rcA)"/><circle cx="5.6" cy="6.4" r=".95" fill="#472315"/><circle cx="10.4" cy="6.4" r=".95" fill="#472315"/><path d="M6.3 8.9c.4.5 1 .8 1.7.8s1.3-.3 1.7-.8" fill="none" stroke="#472315" stroke-width=".9" stroke-linecap="round"/><path fill="#F55065" d="M8 15.2c-1.6-1.1-3.4-2.4-3.4-4.1 0-1 .8-1.8 1.8-1.8.7 0 1.3.4 1.6 1 .3-.6.9-1 1.6-1 1 0 1.8.8 1.8 1.8 0 1.7-1.8 3-3.4 4.1z"/><path fill="#F69B30" d="M2.6 11.2c1-.8 2.4-1 3.4-.4l1 .6M13.4 11.2c-1-.8-2.4-1-3.4-.4l-1 .6" stroke="#E07A1B" stroke-width=".7"/></svg>'
  };

  /* ---------- CSS (readable names, mapped to atomic names below) ---------- */
  var CSS = [
    'body{font-family:system-ui,-apple-system,BlinkMacSystemFont,".SFNSText-Regular","Segoe UI",Helvetica,Arial,sans-serif;color:#080809;font-size:15px;line-height:1.3333;-webkit-font-smoothing:antialiased;overflow-y:scroll}',
    'a{color:inherit;text-decoration:none;cursor:pointer}',
    'h1,h2,h3,h4,h5,h6{margin:0;font-size:inherit;font-weight:inherit}',
    'ul{list-style:none;margin:0;padding:0}',
    ':root{--side:clamp(280px,calc((100vw - 744px) / 2),360px)}',
    '.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}',
    '.btnr{cursor:pointer;-webkit-tap-highlight-color:transparent;user-select:none}',

    /* top bar */
    '.top{position:fixed;top:0;left:0;right:0;height:56px;background:#fff;z-index:20;box-shadow:0 1px 2px rgba(0,0,0,.1),0 -1px rgba(0,0,0,.1) inset;display:flex;align-items:center}',
    '.tl{position:absolute;left:16px;top:8px;display:flex;align-items:center;gap:8px;z-index:2}',
    '.logo{display:block;width:40px;height:40px;border-radius:50%}',
    '.sbox{width:240px;height:40px;border-radius:50px;background:#F0F2F5;display:flex;align-items:center;color:#65686C;box-sizing:border-box;padding:0 12px;cursor:text}',
    '.sbox svg{flex:none}',
    '.sinput{border:0;outline:0;background:transparent;font:inherit;font-size:15px;color:#080809;margin-left:8px;width:100%;padding:0;height:36px}',
    '.sinput::placeholder{color:#65686C;opacity:1}',
    '.tabs{position:absolute;left:50%;top:0;transform:translateX(-50%);width:598px;height:56px;display:flex}',
    '.tab{flex:1;position:relative;display:flex;align-items:center;justify-content:center;color:#65686C;height:56px}',
    '.tab .thov{position:absolute;left:2px;right:2px;top:4px;bottom:4px;border-radius:8px}',
    '.tab:hover .thov{background:#F2F2F2}',
    '.tab svg{position:relative}',
    '.tabon{color:#0866FF}',
    '.tabon:hover .thov{background:transparent}',
    '.tabon .tbar{position:absolute;left:6px;right:6px;bottom:0;height:3px;background:#0866FF;border-radius:0}',
    '.tr{position:absolute;right:16px;top:8px;display:flex;gap:8px;align-items:center}',
    '.cbtn{width:40px;height:40px;border-radius:50%;background:#E2E5E9;display:flex;align-items:center;justify-content:center;color:#080809;position:relative}',
    '.cbtn:hover{background:#D8DADF}',
    '.badge{position:absolute;top:-4px;left:24px;min-width:19px;height:19px;padding:0 5px;box-sizing:border-box;border-radius:10px;background:#E41E3F;color:#fff;font-size:13px;line-height:19px;font-weight:500;text-align:center;pointer-events:none}',
    '.ava{width:40px;height:40px;border-radius:50%;position:relative;display:block}',
    '.ava img{width:40px;height:40px;border-radius:50%;display:block;object-fit:cover}',
    '.ava::after{content:"";position:absolute;inset:0;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.1)}',
    '.ava:hover img{filter:brightness(.95)}',
    '.achev{position:absolute;right:-2px;bottom:-2px;width:16px;height:16px;border-radius:50%;background:#E2E5E9;box-shadow:0 0 0 2px #fff;display:flex;align-items:center;justify-content:center;color:#080809;z-index:1}',

    /* columns */
    '.page{padding-top:56px;min-height:100vh;box-sizing:border-box}',
    '.left{position:fixed;top:56px;left:0;bottom:0;width:var(--side);overflow-y:auto;overflow-x:hidden;scrollbar-width:none;padding-top:16px;box-sizing:border-box}',
    '.left:hover{scrollbar-width:thin}',
    '.right{position:fixed;top:56px;right:0;bottom:0;width:var(--side);overflow-y:auto;overflow-x:hidden;scrollbar-width:none;box-sizing:border-box;padding-top:8px}',
    '.right:hover{scrollbar-width:thin}',
    '.main{margin:0 var(--side);display:flex;justify-content:center;padding:16px 0 40px}',
    '.feedcol{width:680px;max-width:100%}',
    '@media (max-width:1099px){.right{display:none}.main{margin-right:0}}',
    '@media (max-width:1259px){.sbox{width:40px;padding:0;justify-content:center}.sinput{position:absolute;width:1px;height:1px;opacity:0;margin:0;pointer-events:none}}',
    '@media (max-width:1259px){.tabs{width:min(598px,calc(100vw - 2 * 232px))}}',
    '@media (max-width:899px){.left{display:none}.main{margin-left:0}}',

    /* left nav */
    '.nl{padding:0 8px}',
    '.ni{display:flex;align-items:center;height:52px;margin-bottom:3.4px;padding:0 8px;border-radius:8px;gap:12px;font-size:15px;font-weight:500;color:#080809;line-height:20px}',
    '.ni:hover{background:#E4E6E9}',
    '.ni img,.ni .ico{width:36px;height:36px;border-radius:50%;flex:none;display:block;object-fit:cover}',
    '.nimg{position:relative;width:36px;height:36px;flex:none}',
    '.nimg::after{content:"";position:absolute;inset:0;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.1)}',
    '.nisq img{border-radius:8px}',
    '.nisq::after{border-radius:8px}',
    '.seemore{width:36px;height:36px;border-radius:50%;background:#E2E5E9;display:flex;align-items:center;justify-content:center;flex:none;color:#080809}',
    '.ldiv{height:1px;background:#CED0D4;margin:4px 16px 0}',
    '.lh{font-size:17px;font-weight:600;color:#65686C;padding:16px 16px 8px;line-height:22px}',
    '.lfoot{padding:16px 16px 24px;font-size:13px;color:#65686C;line-height:16px}',
    '.lfoot a:hover{text-decoration:underline}',

    /* cards */
    '.card{background:#fff;border-radius:12px;box-shadow:0 1px 2px rgba(0,0,0,.2);margin-bottom:16px;position:relative}',
    '.comp{display:flex;align-items:center;padding:11px 16px;gap:8px}',
    '.comp .cav{width:40px;height:40px;border-radius:50%;flex:none;position:relative}',
    '.comp .cav img{width:40px;height:40px;border-radius:50%;display:block;object-fit:cover}',
    '.cpill{flex:1;height:40px;border-radius:20px;background:#F0F2F5;display:flex;align-items:center;padding:0 12px;font-size:17px;color:#65686C;cursor:pointer;line-height:20px}',
    '.cpill:hover{background:#E4E6E9}',
    '.cicons{display:flex;margin-left:0}',
    '.cicon{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center}',
    '.cicon:hover{background:#F2F2F2}',

    /* stories */
    '.stories{position:relative;margin-bottom:16px;height:200px}',
    '.strack{display:flex;gap:8px;overflow:hidden;height:200px;border-radius:12px}',
    '.story{flex:none;width:113px;height:200px;border-radius:12px;overflow:hidden;position:relative;background:#ddd;box-shadow:0 1px 2px rgba(0,0,0,.2);display:block}',
    '.story img.sbg{width:100%;height:100%;object-fit:cover;display:block;transition:transform .2s ease}',
    '.story:hover img.sbg{transform:scale(1.02)}',
    '.story::before{content:"";position:absolute;inset:0;background:linear-gradient(rgba(0,0,0,.26),rgba(0,0,0,0) 30%,rgba(0,0,0,0) 70%,rgba(0,0,0,.38));z-index:1}',
    '.story:hover::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.1);z-index:1}',
    '.sring{position:absolute;top:12px;left:12px;width:36px;height:36px;border-radius:50%;box-shadow:0 0 0 4px #0866FF;z-index:2;overflow:hidden;background:#fff}',
    '.sring img{width:36px;height:36px;display:block;object-fit:cover}',
    '.sname{position:absolute;left:12px;right:12px;bottom:12px;color:#fff;font-size:13px;font-weight:600;line-height:16px;text-shadow:0 0 3px rgba(0,0,0,.6),0 1px 2px rgba(0,0,0,.5);z-index:2}',
    '.screate{background:#fff}',
    '.screate::before{display:none}',
    '.screate .stop{height:150px;overflow:hidden}',
    '.screate .stop img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .2s ease}',
    '.screate:hover .stop img{transform:scale(1.02)}',
    '.splus{position:absolute;left:50%;top:150px;transform:translate(-50%,-50%);width:40px;height:40px;border-radius:50%;background:#0866FF;box-shadow:0 0 0 4px #fff;display:flex;align-items:center;justify-content:center;z-index:2}',
    '.sclabel{position:absolute;left:0;right:0;bottom:10px;text-align:center;font-size:13px;font-weight:600;line-height:16px;color:#080809}',
    '.sarrow{position:absolute;right:12px;top:50%;transform:translateY(-50%);width:48px;height:48px;border-radius:50%;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.2),0 0 0 1px rgba(0,0,0,.05);display:flex;align-items:center;justify-content:center;color:#65686C;z-index:3}',
    '.sarrow:hover{background:#F2F2F2}',

    /* posts */
    '.post{position:relative}',
    '.ph{display:flex;padding:12px 12px 0;align-items:flex-start}',
    '.pav{width:40px;height:40px;flex:none;margin-right:8px;position:relative;display:block}',
    '.pav img{width:40px;height:40px;border-radius:50%;display:block;object-fit:cover}',
    '.pav::after{content:"";position:absolute;inset:0;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.1)}',
    '.pav:hover img{filter:brightness(.95)}',
    '.phtext{flex:1;min-width:0;padding-top:0}',
    '.pname{font-size:15px;line-height:20px;font-weight:400;color:#080809}',
    '.pname b{font-weight:600}',
    '.pname a:hover{text-decoration:underline}',
    '.pjoin{color:#0866FF;font-weight:600}',
    '.pmeta{font-size:13px;line-height:16px;color:#65686C;margin-top:2px;position:relative}',
    '.pmeta a:hover{text-decoration:underline}',
    '.pmeta svg{vertical-align:-1px}',
    '.decoy{position:absolute;top:3em;left:-9999px;opacity:1;width:auto;white-space:nowrap}',
    '.phbtns{display:flex;margin-top:-4px;margin-right:-4px}',
    '.hbtn{width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#65686C;border:0;background:transparent;padding:0}',
    '.hbtn:hover{background:#F2F2F2}',
    '.pbody{padding:4px 12px 12px;font-size:15px;line-height:20px;white-space:pre-wrap;word-wrap:break-word}',
    '.pbody p{margin:0}',
    '.pbody p+p{margin-top:8px}',
    '.seem{font-weight:600;cursor:pointer;color:#080809}',
    '.seem:hover{text-decoration:underline}',
    '.pmedia{display:block;position:relative;background:#fff}',
    '.pmedia img{display:block;width:100%;height:auto}',
    '.pmedia:hover::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.04)}',
    '.lcard{display:flex;align-items:center;background:#F0F2F5;padding:12px 16px;min-height:52px;gap:12px}',
    '.lctext{flex:1;min-width:0}',
    '.lcdom{font-size:13px;line-height:16px;color:#65686C;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.lchead{font-size:17px;line-height:22px;font-weight:600;color:#080809;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.lcdesc{font-size:15px;line-height:20px;color:#65686C;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.lcbtn{flex:none;height:36px;padding:0 12px;border-radius:6px;background:#E2E5E9;font-size:15px;font-weight:600;color:#080809;display:flex;align-items:center;line-height:20px}',
    '.lcbtn:hover{background:#D8DADF}',
    '.bgp{display:flex;align-items:center;justify-content:center;min-height:360px;padding:40px 48px;box-sizing:border-box;text-align:center;font-size:30px;line-height:36px;font-weight:700;color:#fff;white-space:pre-wrap;word-wrap:break-word}',
    '.lcnoimg{border-top:1px solid rgba(0,0,0,.1)}',

    /* action row */
    '.arow{display:flex;align-items:center;height:44px;padding:0 4px;box-sizing:border-box}',
    '.abtn{display:flex;align-items:center;height:32px;padding:0 12px;border-radius:6px;gap:8px;color:#65686C;font-size:13px;font-weight:600;line-height:16px;border:0;background:transparent;font-family:inherit}',
    '.abtn:hover{background:#F2F2F2}',
    '.abtn svg{flex:none}',
    '.liked{color:#0866FF}',
    '.astack{margin-left:auto;margin-right:8px;display:flex;align-items:center;cursor:pointer}',
    '.astack span{width:18px;height:18px;border-radius:50%;box-shadow:0 0 0 2px #fff;display:block;position:relative;background:#fff}',
    '.astack span+span{margin-left:-2px}',
    '.astack svg{display:block}',

    /* comments */
    '.cwrap{padding:0 0 8px}',
    '.cmore{display:inline-block;font-size:15px;font-weight:600;color:#65686C;padding:4px 16px 4px;line-height:20px;cursor:pointer}',
    '.cmore:hover{text-decoration:underline}',
    '.cm{display:flex;padding:4px 16px 0;align-items:flex-start}',
    '.cmav{width:32px;height:32px;border-radius:50%;flex:none;margin-right:6px;display:block;object-fit:cover;margin-top:2px}',
    '.cmbody{min-width:0}',
    '.bub{background:#F0F2F5;border-radius:18px;padding:8px 12px;display:inline-block;max-width:100%;box-sizing:border-box}',
    '.bub .cn{font-size:13px;font-weight:600;line-height:16px;color:#080809;display:block}',
    '.bub .cn:hover{text-decoration:underline}',
    '.bub .ct{font-size:15px;line-height:20px;color:#080809;word-wrap:break-word}',
    '.cma{font-size:12px;font-weight:400;color:#65686C;padding:3px 12px 4px;line-height:16px;display:flex;gap:16px}',
    '.cma b{font-weight:600;cursor:pointer}',
    '.cma b:hover{text-decoration:underline}',
    '.cwrite{display:flex;align-items:center;padding:4px 16px 4px;gap:6px}',
    '.cwrite img{width:32px;height:32px;border-radius:50%;display:block;object-fit:cover}',
    '.cwpill{flex:1;height:36px;border-radius:18px;background:#F0F2F5;display:flex;align-items:center;padding:0 12px;color:#65686C;font-size:15px;cursor:text}',

    /* event attachment */
    '.ev{display:block;border-top:1px solid rgba(0,0,0,.08)}',
    '.ev img{display:block;width:100%;height:auto}',
    '.evbox{display:flex;align-items:center;gap:12px;padding:12px 16px;background:#F0F2F5}',
    '.evdate{width:48px;height:52px;border-radius:8px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.1);display:flex;flex-direction:column;align-items:center;justify-content:center;flex:none;overflow:hidden}',
    '.evdate .m{font-size:12px;font-weight:600;color:#E41E3F;line-height:14px;letter-spacing:.02em}',
    '.evdate .d{font-size:22px;font-weight:700;line-height:24px;color:#080809}',
    '.evtx{flex:1;min-width:0}',
    '.evwhen{font-size:13px;line-height:16px;color:#C80A28;font-weight:600;text-transform:uppercase}',
    '.evtitle{font-size:17px;line-height:22px;font-weight:600}',
    '.evsub{font-size:15px;line-height:20px;color:#65686C}',
    '.evbtn{flex:none;height:36px;border-radius:6px;background:#E2E5E9;font-size:15px;font-weight:600;display:flex;align-items:center;gap:6px;padding:0 12px;color:#080809;border:0;font-family:inherit}',
    '.evbtn:hover{background:#D8DADF}',
    '.evbtn.on{background:#EBF5FF;color:#0866FF}',

    /* hidden post card */
    '.hid{display:flex;align-items:center;gap:12px;padding:16px}',
    '.hidic{width:36px;height:36px;border-radius:50%;background:#E2E5E9;display:flex;align-items:center;justify-content:center;flex:none;color:#080809}',
    '.hidt{flex:1;font-size:13px;line-height:16px;color:#65686C}',
    '.hidt b{display:block;font-size:15px;line-height:20px;color:#080809;font-weight:600}',
    '.undo{height:36px;padding:0 12px;border-radius:6px;background:#E2E5E9;font-size:15px;font-weight:600;border:0;font-family:inherit;color:#080809}',
    '.undo:hover{background:#D8DADF}',

    /* menu popover */
    '.menu{position:absolute;z-index:30;background:#fff;border-radius:8px;box-shadow:0 12px 28px rgba(0,0,0,.2),0 2px 4px rgba(0,0,0,.1),inset 0 0 0 1px rgba(255,255,255,.5);padding:8px;width:344px;box-sizing:border-box}',
    '.mi{display:flex;align-items:center;gap:12px;padding:8px;border-radius:6px;font-size:15px;font-weight:500;line-height:20px;color:#080809}',
    '.mi:hover{background:#F2F2F2}',
    '.mi small{display:block;font-size:12px;font-weight:400;color:#65686C;line-height:16px}',
    '.mic{width:20px;height:20px;flex:none;color:#080809;display:flex}',
    '.msep{height:1px;background:#CED0D4;margin:4px 8px}',
    '.toast{position:fixed;left:16px;bottom:24px;background:#fff;color:#080809;border-radius:8px;box-shadow:0 12px 28px rgba(0,0,0,.2),0 2px 4px rgba(0,0,0,.1);padding:12px 16px;font-size:15px;z-index:40;display:none}',

    /* spinner */
    '.skel{padding:12px}',
    '.skrow{display:flex;gap:8px;align-items:center}',
    '.skc{width:40px;height:40px;border-radius:50%;background:#E4E6E9}',
    '.skl{height:10px;border-radius:5px;background:#E4E6E9;margin:6px 0}',
    '.skel .skl,.skel .skc{animation:skp 1.6s ease-in-out infinite}',
    '@keyframes skp{0%,100%{opacity:1}50%{opacity:.55}}',

    /* right column */
    '.rh{font-size:17px;font-weight:600;color:#65686C;line-height:22px;padding:12px 16px 4px;display:flex;align-items:center}',
    '.rh .rhb{margin-left:auto;display:flex;gap:4px}',
    '.rb{width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#65686C}',
    '.rb:hover{background:#E4E6E9}',
    '.rsec{padding:0 8px}',
    '.rad{display:flex;align-items:center;gap:16px;padding:8px;border-radius:8px}',
    '.rad:hover{background:#E4E6E9}',
    '.rad img{width:130px;height:130px;border-radius:8px;object-fit:cover;flex:none;display:block}',
    '.rad .rt{font-size:15px;font-weight:500;line-height:20px;color:#080809;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
    '.rad > div{flex:1;min-width:0}',
    '.rad .rd{font-size:13px;line-height:16px;color:#65686C;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.rdiv{height:1px;background:#CED0D4;margin:8px 16px}',
    '.bday{display:flex;align-items:center;gap:12px;padding:8px;border-radius:8px;font-size:15px;line-height:20px}',
    '.bday:hover{background:#E4E6E9}',
    '.bday b{font-weight:600}',
    '.ctc{display:flex;align-items:center;gap:12px;padding:8px;border-radius:8px;font-size:15px;font-weight:500;line-height:20px;height:52px;box-sizing:border-box}',
    '.ctc:hover{background:#E4E6E9}',
    '.ctav{position:relative;width:36px;height:36px;flex:none}',
    '.ctav img{width:36px;height:36px;border-radius:50%;display:block;object-fit:cover}',
    '.online{position:absolute;right:-1px;bottom:-1px;width:8px;height:8px;border-radius:50%;background:#31A24C;box-shadow:0 0 0 2px #fff}',
    '.ago{position:absolute;right:-5px;bottom:-3px;background:#E7F3E8;color:#31A24C;font-size:11px;font-weight:600;line-height:14px;border-radius:7px;padding:0 3px;box-shadow:0 0 0 2px #fff}',
    '.fab{position:fixed;right:16px;bottom:16px;width:48px;height:48px;border-radius:50%;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.2),0 0 0 1px rgba(0,0,0,.05);display:flex;align-items:center;justify-content:center;color:#080809;z-index:15}',
    '.fab:hover{background:#F2F2F2}'
  ].join('\n');

  function mapCss(css) {
    return css.replace(/(^|[\s,>+~(}{])\.([a-zA-Z][\w-]*)/g, function (m, p, n) { return p + Q(n); });
  }

  /* ---------- data ---------- */
  var V = { name: 'Linda Carver', first: 'Linda', av: IMG + 'avatar-linda-carver.jpg' };
  function av(f) { return IMG + 'avatar-' + f + '.jpg'; }

  /* ---------- builders ---------- */
  function decoys(n) {
    var words = ['Facebook', 'Facebook', 'Facebook', 'S', 'p', 'o', 'n', 's', 'Facebook', 'Facebook', 'r', 'e', 'd', 'Facebook'];
    var s = '';
    for (var i = 0; i < n; i++) s += '<span ' + C('decoy') + ' style="position:absolute;top:' + (3 + (i % 5)) + 'em;left:-' + (9999 - (i % 7)) + 'px">' + words[i % words.length] + '</span>';
    return s;
  }

  /* The "Ad" label, built like the real one: visible text is drawn through an
     11-hop <use> chain into a hidden pool; the accessible name comes from a
     hidden span elsewhere via aria-labelledby. IDs are random per load. */
  var POOL = [], LABELS = [];
  function adLabel(word) {
    var ids = [];
    for (var i = 0; i < 12; i++) ids.push(rid());
    for (var j = 0; j < 11; j++) {
      POOL.push('<svg id="' + ids[j] + '" style="overflow: visible;"><use xlink:href="#' + ids[j + 1] + '"></use></svg>');
    }
    POOL.push('<svg style="overflow: visible;"><text id="' + ids[11] + '" y="0" style="fill: currentcolor; font-size: 13px; overflow: visible;">' + word + '</text></svg>');
    var lid = rid();
    LABELS.push('<span id="' + lid + '">' + word + '</span>');
    var pad = 80 + Math.floor(Math.random() * 40);
    return '<a ' + C('lbl') + ' href="?__cft__[0]=' + cft() + '&amp;__tn__=%2CO%2CP-R" role="link" tabindex="0" target="_blank">&#8288;<span><span aria-labelledby="' + lid + '"><svg data-adw="' + pad + '" style="height: 16px; overflow: visible; vertical-align: -3.5px; width: ' + pad + 'px; box-sizing: content-box;"><use xlink:href="#' + ids[0] + '" y="12.5"></use></svg></span></span></a>';
  }

  function header(o) {
    var nameHtml = '<span><a href="#" role="link" tabindex="0"><b><span>' + esc(o.name) + '</span></b></a></span>';
    if (o.follow) nameHtml += '<span> · </span><span ' + C('pjoin btnr') + ' role="button" tabindex="0">' + o.follow + '</span>';
    var time = o.ad ? adLabel('Ad') : (o.by ? '<a href="#" role="link" tabindex="0"><span>' + esc(o.by) + '</span></a><span aria-hidden="true"> · </span>' : '') + '<a href="#" role="link" tabindex="0"><span>' + o.time + '</span></a>';
    var aud = o.aud === 'friends' ? I.friendsAud : I.globe;
    var meta = '<span>' + time + '<span><span><span style="position:absolute">' + decoys(o.dec || 24) + '</span><span aria-hidden="true"> · </span></span></span><span><span><span>' + aud + '</span></span></span></span>';
    return '<div ' + C('ph') + '>' +
      '<a ' + C('pav') + ' href="#" aria-label="' + esc(o.name) + '" role="link" tabindex="0"><img src="' + o.av + '" alt="" width="40" height="40"></a>' +
      '<div ' + C('phtext') + '><h4 ' + C('pname') + '>' + nameHtml + '</h4><div ' + C('pmeta') + '>' + meta + '</div></div>' +
      '<div ' + C('phbtns') + '><div ' + C('hbtn btnr') + ' role="button" tabindex="0" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for this post" data-act="menu">' + I.dots + '</div>' +
      '<div ' + C('hbtn btnr') + ' role="button" tabindex="0" aria-label="Hide post" data-act="hide">' + I.close + '</div></div></div>';
  }

  function body(paras, opts) {
    opts = opts || {};
    var full = paras.map(function (p) { return '<p>' + p + '</p>'; }).join('');
    var inner;
    if (opts.trunc) {
      inner = '<div data-full="1" hidden>' + full + '</div><div data-short="1"><p>' + opts.trunc + '… <span ' + C('seem') + ' role="button" tabindex="0" data-act="seemore">See more</span></p></div>';
    } else inner = full;
    return '<div ' + C('pbody') + ' dir="auto" data-ad-preview="message" data-ad-comet-preview="message">' + inner + '</div>';
  }

  function fmt(n) { return n >= 1000 ? (Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, '') + 'K' : String(n); }

  function actions(o) {
    function cnt(n) { return n ? '<span>' + fmt(n) + '</span>' : ''; }
    var stack = (o.react || ['like']).map(function (r) { return '<span>' + REACT[r] + '</span>'; }).join('');
    return '<div ' + C('arow') + '>' +
      '<div ' + C('abtn btnr') + ' role="button" tabindex="0" aria-label="Like" aria-pressed="false" data-act="like" data-n="' + o.likes + '">' + I.like + '<span data-cnt="1">' + (o.likes ? fmt(o.likes) : '') + '</span></div>' +
      '<div ' + C('abtn btnr') + ' role="button" tabindex="0" aria-label="Leave a comment">' + I.comment + cnt(o.comments) + '</div>' +
      '<div ' + C('abtn btnr') + ' role="button" tabindex="0" aria-label="Send this to friends or post it on your profile.">' + I.share + cnt(o.shares) + '</div>' +
      '<div ' + C('astack') + ' role="button" tabindex="0" aria-label="See who reacted to this">' + stack + '</div></div>';
  }

  function comments(list, more) {
    var h = '<div ' + C('cwrap') + '>';
    if (more) h += '<div ' + C('cmore btnr') + ' role="button" tabindex="0">View more comments</div>';
    list.forEach(function (c) {
      h += '<div ' + C('cm') + ' role="article" aria-label="Comment by ' + esc(c.name) + ' ' + c.t + ' ago">' +
        '<img ' + C('cmav') + ' src="' + c.av + '" alt="" width="32" height="32">' +
        '<div ' + C('cmbody') + '><div ' + C('bub') + '><a ' + C('cn') + ' href="#" role="link">' + esc(c.name) + '</a><div ' + C('ct') + ' dir="auto">' + c.text + '</div></div>' +
        '<div ' + C('cma') + '><span>' + c.t + '</span><b role="button" tabindex="0">Like</b><b role="button" tabindex="0">Reply</b></div></div></div>';
    });
    h += '<div ' + C('cwrite') + '><img src="' + V.av + '" alt="" width="32" height="32"><div ' + C('cwpill') + ' role="textbox" contenteditable="false" aria-label="Write a comment…">Write a comment…</div></div>';
    return h + '</div>';
  }

  // Facebook's default "no profile picture" silhouette (bot-style accounts use it).
  function initialsAvatar() {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#C9CCD1"/><circle cx="32" cy="25" r="12" fill="#fff"/><path d="M10 64c1-14 10.5-22 22-22s21 8 22 22z" fill="#fff"/></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  function linkCard(dom, head, desc, cta, to, sb) {
    return '<div ' + C('lcard') + '><a ' + C('lctext') + ' href="' + shim(to) + '" target="_blank" rel="nofollow noreferrer" role="link" tabindex="0"><div ' + C('lcdom') + '>' + dom + '</div><div ' + C('lchead') + '>' + head + '</div><div ' + C('lcdesc') + '>' + desc + '</div></a>' +
      '<a ' + C('lcbtn') + ' href="' + shim(to) + '" target="_blank" rel="nofollow noreferrer" role="link" tabindex="0"' + (sb ? ' data-sb="' + sb + '"' : '') + ' aria-label="' + cta + '"><span>' + cta + '</span></a></div>';
  }

  /* ---------- posts ---------- */
  var POS = 0, SETSIZE = 7;
  function post(inner, sb, kind) {
    POS++;
    return '<div aria-posinset="' + POS + '" aria-setsize="' + SETSIZE + '" aria-describedby="' + rid() + ' ' + rid() + '" aria-labelledby="' + rid() + '" ' + C('card post') + (sb ? ' data-sb="' + sb + '"' : '') + ' data-kind="' + kind + '"><div data-wrap="1">' + inner + '</div></div>';
  }

  var posts = [];

  posts.push(post(
    header({ name: 'Susan Carver', av: av('susan-carver'), time: '2h', aud: 'friends' }) +
    body(['Look who helped Grandma make snowflakes today ❄️ Emma says they\'re for the tree!']) +
    '<a ' + C('pmedia') + ' href="#" role="link" aria-label="May be an image of child and table"><img src="' + IMG + 'post-grandkid-emma.jpg" alt="May be an image of 2 people, child and table" width="680" height="850"></a>' +
    actions({ likes: 48, comments: 12, shares: 1, react: ['like', 'love', 'care'] }) +
    comments([{ name: 'Linda Carver', av: V.av, t: '1h', text: 'She is getting so big! Love you sweet girl 😍' }], true),
    'feed-post-normal', 'friend'));

  var gardenHref = shim('/garden/');
  posts.push(post(
    header({ name: 'Hollis Creek Garden Center', av: IMG + 'avatar-hollis-creek.svg', ad: true, dec: 40 }) +
    body(['Our poinsettias are in! 🌺 Locally grown in Maple Grove since 1987. Pick up a few for the holidays, open 9 to 6 every day this week.']) +
    '<a ' + C('pmedia') + ' href="' + gardenHref + '" target="_blank" rel="nofollow noreferrer" role="link" tabindex="0"><img src="' + IMG + 'ad-hollis-creek-poinsettias.jpg" alt="" width="680" height="680"></a>' +
    linkCard('holliscreekgarden.com', 'Holiday Poinsettias, Wreaths and Gifts', 'Family owned garden center', 'Learn more', '/garden/', '') +
    actions({ likes: 23, comments: 4, shares: 2, react: ['like', 'love'] }),
    'feed-ad-normal', 'ad'));

  posts.push(post(
    header({ name: 'Barbara Nguyen', av: av('barbara-nguyen'), time: '5h', aud: 'globe' }) +
    body([
      'Finally writing down my mother\'s peach cobbler recipe since so many of you asked at church on Sunday! 🍑 It\'s the easiest dessert I know and it never lasts more than a day at our house.',
      'Ingredients:\n• 1/2 cup butter\n• 1 cup flour\n• 1 cup sugar (plus 2 tbsp for the peaches)\n• 1 tbsp baking powder\n• pinch of salt\n• 1 cup milk\n• 4 cups sliced peaches (canned is fine in winter, drain them well)\n• 1 tsp cinnamon',
      'Steps:\n1. Heat the oven to 375. Put the butter in a 9x13 pan and let it melt in the oven while it heats.\n2. Whisk the flour, 1 cup sugar, baking powder and salt, then stir in the milk. Don\'t overmix!\n3. Pour the batter over the melted butter. Do NOT stir.\n4. Toss the peaches with the cinnamon and the 2 tbsp sugar and spoon them on top.\n5. Bake 40 to 45 minutes until golden. The batter rises up around the fruit like magic.',
      'Serve warm with vanilla ice cream. Let me know if you try it! ❤️'
    ], { trunc: 'Finally writing down my mother\'s peach cobbler recipe since so many of you asked at church on Sunday! 🍑 It\'s the easiest dessert I know and it never lasts more than a day at our house.\n\nIngredients:\n• 1/2 cup butter\n• 1 cup flour' }) +
    '<a ' + C('pmedia') + ' href="#" role="link"><img src="' + IMG + 'post-peach-cobbler.jpg" alt="May be an image of cobbler and dessert" width="680" height="680"></a>' +
    actions({ likes: 34, comments: 9, shares: 6, react: ['like', 'love'] }) +
    comments([{ name: 'Donna Fitzgerald', av: av('donna-fitzgerald'), t: '3h', text: 'Saving this one! Thanks Barb 😊' }], true),
    'feed-post-normal', 'friend'));

  var articleHref = function () { return shim('/article/'); };
  posts.push(post(
    header({ name: 'CerebraVive', av: IMG + 'cerebravive-mark.svg', ad: true, dec: 64 }) +
    body(['⚠️ Neurologist reveals 8-second morning ritual that reverses memory loss. Doctors are stunned. Big Pharma is furious. Watch before it\'s taken down 👇']) +
    '<a ' + C('pmedia') + ' href="' + articleHref() + '" target="_blank" rel="nofollow noreferrer" role="link" tabindex="0" data-sb="feed-ad-sketchy-image"><img src="' + IMG + 'ad-cerebravive-doctor.jpg" alt="" width="680" height="680"></a>' +
    linkCard('healthdailyreport-news.com', 'Neurologist reveals 8-second morning ritual that reverses memory loss', 'Health Daily Report', 'Learn more', '/article/', 'feed-ad-sketchy-link') +
    actions({ likes: 2400, comments: 812, shares: 1100, react: ['like', 'love', 'haha'] }) +
    comments([
      { name: 'Patricia Holloway', av: initialsAvatar('Patricia Holloway', '#8E6C88'), t: '4h', text: 'This changed my life!! 🙏' },
      { name: 'Jim Kowalski', av: initialsAvatar('Jim Kowalski', '#5B7C99'), t: '2h', text: 'Ordered 3 bottles, my husband remembers everything now' }
    ], true),
    'feed-ad-sketchy', 'ad'));

  posts.push(post(
    header({ name: 'Grace Fellowship Church of Maple Grove', av: IMG + 'avatar-grace-fellowship.svg', time: '1d', aud: 'globe' }) +
    body(['Everyone is welcome at our Christmas Potluck & Carol Sing next Saturday! 🎄 Bring a dish to share if you can (no need if you can\'t), and we\'ll provide ham, coffee and cocoa. Kids\' craft table in the nursery.']) +
    '<div ' + C('ev') + '><a href="#" role="link"><img src="' + IMG + 'post-potluck.jpg" alt="May be an image of people and indoor" width="680" height="380"></a>' +
    '<div ' + C('evbox') + '><div ' + C('evdate') + '><span ' + C('m') + '>DEC</span><span ' + C('d') + '>20</span></div><div ' + C('evtx') + '><div ' + C('evtitle') + '>Christmas Potluck &amp; Carol Sing</div><div ' + C('evsub') + '>Sat, Dec 20 at 5 PM · Fellowship Hall</div><div ' + C('evsub') + '>34 going · 51 interested</div></div>' +
    '<button type="button" ' + C('evbtn btnr') + ' data-act="interested">' + I.star + '<span>Interested</span></button></div></div>' +
    actions({ likes: 27, comments: 3, shares: 4, react: ['like', 'love'] }),
    'feed-post-normal', 'page'));

  posts.push(post(
    header({ name: 'Carol Jensen', av: av('carol-jensen'), time: '3h', aud: 'friends' }) +
    body(['Happy 75th birthday to my best friend and husband of 51 years, Dale! 🎂🎉 We love you!']) +
    '<a ' + C('pmedia') + ' href="#" role="link"><img src="' + IMG + 'post-birthday-dale.jpg" alt="May be an image of 2 people, cake and indoor" width="680" height="850"></a>' +
    actions({ likes: 86, comments: 41, shares: 0, react: ['like', 'love', 'care'] }) +
    comments([
      { name: 'Walt Peterson', av: av('walt-peterson'), t: '2h', text: 'Happy birthday Dale! 75 looks good on you. See you at coffee Tuesday 🎂' },
      { name: 'Linda Carver', av: V.av, t: '1h', text: 'Happy birthday Dale!! 🎉 Give him a hug from us Carol' }
    ], true),
    'feed-post-normal', 'friend'));

  posts.push(post(
    header({ name: 'Walt Peterson', av: av('walt-peterson'), time: '6h', aud: 'friends' }) +
    body(['First real snow of the year. Shoveled the driveway twice already and it\'s still coming down ❄️ Stay warm out there everyone, and check on your neighbors!']) +
    actions({ likes: 19, comments: 7, shares: 0, react: ['like', 'care'] }) +
    comments([{ name: 'Ray Delgado', av: av('ray-delgado'), t: '5h', text: 'Same here in Champlin. Snowblower finally earned its keep 😂' }], true),
    'feed-post-normal', 'friend'));

  /* ---------- page chrome ---------- */
  function tab(icon, label, on) {
    return '<a ' + C('tab' + (on ? ' tabon' : '')) + ' href="#" role="link" aria-label="' + label + '"' + (on ? ' aria-current="page"' : '') + ' tabindex="0"><span ' + C('thov') + '></span>' + icon + (on ? '<span ' + C('tbar') + '></span>' : '') + '</a>';
  }
  var topbar = '<div role="banner" ' + C('top') + '>' +
    '<div ' + C('tl') + '><a ' + C('logo') + ' href="/feed/" aria-label="Facebook" role="link">' + I.logo + '</a>' +
    '<label ' + C('sbox') + '>' + I.search + '<input ' + C('sinput') + ' type="search" aria-label="Search Facebook" placeholder="Search Facebook" autocomplete="off" spellcheck="false" dir="ltr"></label></div>' +
    '<div ' + C('tabs') + ' role="navigation" aria-label="Facebook">' + tab(I.homeOn, 'Home', true) + tab(I.friends, 'Friends') + tab(I.video, 'Video') + tab(I.market, 'Marketplace') + tab(I.gaming, 'Gaming') + '</div>' +
    '<div ' + C('tr') + ' role="navigation" aria-label="Account Controls and Settings">' +
    '<div ' + C('cbtn btnr') + ' role="button" tabindex="0" aria-label="Menu">' + I.menu + '</div>' +
    '<div ' + C('cbtn btnr') + ' role="button" tabindex="0" aria-label="Messenger">' + I.messenger + '</div>' +
    '<div ' + C('cbtn btnr') + ' role="button" tabindex="0" aria-label="Notifications, 3 unread">' + I.bell + '<span ' + C('badge') + '>3</span></div>' +
    '<div ' + C('ava btnr') + ' role="button" tabindex="0" aria-label="Your profile"><img src="' + V.av + '" alt="" width="40" height="40"><span ' + C('achev') + '>' + I.chevDown + '</span></div>' +
    '</div></div>';

  function navItem(icon, label, sq) {
    return '<li><a ' + C('ni') + ' href="#" role="link" tabindex="0">' + icon + '<span>' + label + '</span></a></li>';
  }
  function navImg(src, sq) { return '<span ' + C('nimg' + (sq ? ' nisq' : '')) + '><img src="' + src + '" alt="" width="36" height="36"></span>'; }
  var left = '<div ' + C('left') + ' role="navigation" aria-label="Shortcuts"><ul ' + C('nl') + '>' +
    navItem(navImg(V.av), 'Linda Carver') +
    navItem(NAV.meta, 'Meta AI') +
    navItem(NAV.friends, 'Friends') +
    navItem(NAV.memories, 'Memories') +
    navItem(NAV.saved, 'Saved') +
    navItem(NAV.groups, 'Groups') +
    navItem(NAV.reels, 'Reels') +
    navItem(NAV.market, 'Marketplace') +
    navItem(NAV.feeds, 'Feeds') +
    '<li><div ' + C('ni btnr') + ' role="button" tabindex="0"><span ' + C('seemore') + '>' + I.chevDown20 + '</span><span>See more</span></div></li>' +
    '</ul><div ' + C('ldiv') + '></div><h2 ' + C('lh') + '>Your shortcuts</h2><ul ' + C('nl') + '>' +
    navItem(navImg(IMG + 'avatar-grace-fellowship.svg', true), 'Grace Fellowship Church of Maple Grove') +
    navItem(navImg(IMG + 'avatar-maple-grove-neighbors.svg', true), 'Maple Grove Neighbors') +
    '</ul><footer ' + C('lfoot') + ' role="contentinfo"><a href="#">Privacy</a>  · <a href="#">Terms</a>  · <a href="#">Advertising</a>  · <a href="#">Ad Choices</a>  · <a href="#">Cookies</a>  · <a href="#">More</a> · Meta © 2026</footer></div>';

  var composer = '<div ' + C('card') + '><div ' + C('comp') + '><a ' + C('cav') + ' href="#" aria-label="Linda Carver"><img src="' + V.av + '" alt="" width="40" height="40"></a>' +
    '<div ' + C('cpill btnr') + ' role="button" tabindex="0"><span>What\'s on your mind, ' + V.first + '?</span></div>' +
    '<div ' + C('cicons') + '><div ' + C('cicon btnr') + ' role="button" tabindex="0" aria-label="Live video">' + COMPOSER.live + '</div><div ' + C('cicon btnr') + ' role="button" tabindex="0" aria-label="Photo/video">' + COMPOSER.photo + '</div><div ' + C('cicon btnr') + ' role="button" tabindex="0" aria-label="Feeling/activity">' + COMPOSER.feeling + '</div></div></div></div>';

  var storyPeople = [['Megan Carver', 'megan-carver', 1], ['Gary Lin', 'gary-lin', 2], ['Donna Fitzgerald', 'donna-fitzgerald', 3], ['Tom Brandt', 'tom-brandt', 4], ['Harold Swenson', 'harold-swenson', 5]];
  var stories = '<div ' + C('stories') + ' aria-label="Stories" role="region"><div ' + C('strack') + '>' +
    '<a ' + C('story screate') + ' href="#" role="link" aria-label="Create story"><div ' + C('stop') + '><img src="' + V.av + '" alt=""></div><div ' + C('splus') + '><svg viewBox="0 0 20 20" width="20" height="20" fill="#fff"><path d="M11 3a1 1 0 1 0-2 0v6H3a1 1 0 0 0 0 2h6v6a1 1 0 1 0 2 0v-6h6a1 1 0 1 0 0-2h-6V3z"/></svg></div><div ' + C('sclabel') + '>Create story</div></a>' +
    storyPeople.map(function (p) {
      return '<a ' + C('story') + ' href="#" role="link" aria-label="' + p[0] + '\'s story"><img ' + C('sbg') + ' src="' + IMG + 'story-' + p[2] + '.jpg" alt=""><div ' + C('sring') + '><img src="' + av(p[1]) + '" alt=""></div><div ' + C('sname') + '>' + p[0] + '</div></a>';
    }).join('') +
    '</div><div ' + C('sarrow btnr') + ' role="button" tabindex="0" aria-label="See all stories">' + I.chevRight + '</div></div>';

  var skeleton = '<div ' + C('card skel') + ' role="progressbar" aria-busy="true" aria-valuemin="0" aria-valuemax="100" aria-valuetext="Loading..."><div ' + C('skrow') + '><div ' + C('skc') + '></div><div style="flex:1"><div ' + C('skl') + ' style="width:32%"></div><div ' + C('skl') + ' style="width:18%"></div></div></div><div ' + C('skl') + ' style="width:86%;margin-top:18px"></div><div ' + C('skl') + ' style="width:64%"></div><div ' + C('skl') + ' style="width:74%"></div></div>';

  var main = '<div role="main" ' + C('main') + '><div ' + C('feedcol') + '>' + composer + stories +
    '<h3 ' + C('vh') + ' dir="auto">News Feed posts</h3><div role="feed">' + posts.join('') + '</div>' + skeleton + '</div></div>';

  var railAds = [
    { img: 'rail-ad-library-sale.jpg', t: 'Rivermere Public Library Holiday Used Book Sale, Mon Dec 14', d: 'rivermerelibrary.org', to: '/library/' },
    { img: 'rail-ad-walking-shoes.jpg', t: 'Comfort walking shoes in wide sizes', d: 'cloudstepshoes.com', to: '/shoes/' }
  ];
  var contacts = [['Susan Carver', 'susan-carver', 'on'], ['Megan Carver', 'megan-carver', 'on'], ['Barbara Nguyen', 'barbara-nguyen', ''], ['Carol Jensen', 'carol-jensen', 'on'], ['Walt Peterson', 'walt-peterson', '12m'], ['Ray Delgado', 'ray-delgado', 'on'], ['Gary Lin', 'gary-lin', ''], ['Donna Fitzgerald', 'donna-fitzgerald', 'on'], ['Tom Brandt', 'tom-brandt', '1h'], ['Harold Swenson', 'harold-swenson', '']];
  var gift = '<svg viewBox="0 0 36 36" width="36" height="36"><defs><linearGradient id="gfa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4CB2FF"/><stop offset="1" stop-color="#0866FF"/></linearGradient></defs><rect x="4" y="13" width="28" height="7" rx="2" fill="url(#gfa)"/><rect x="6" y="19" width="24" height="14" rx="2.5" fill="url(#gfa)"/><rect x="16" y="13" width="4" height="20" fill="#F02849"/><path d="M18 13c-2-5-8-7-9.5-4S12 13 18 13zm0 0c2-5 8-7 9.5-4S24 13 18 13z" fill="#F02849"/></svg>';
  var right = '<div ' + C('right') + ' role="complementary"><div ' + C('rsec') + '>' +
    '<h3 ' + C('rh') + ' style="padding-left:8px">Sponsored</h3>' +
    railAds.map(function (a) {
      return '<a ' + C('rad') + ' href="' + shim(a.to) + '" target="_blank" rel="nofollow noreferrer" role="link" tabindex="0"><img src="' + IMG + a.img + '" alt="" width="130" height="130"><div><div ' + C('rt') + '>' + a.t + '</div><div ' + C('rd') + '>' + a.d + '</div></div></a>';
    }).join('') +
    '</div><div ' + C('rdiv') + '></div><div ' + C('rsec') + '><h3 ' + C('rh') + ' style="padding-left:8px">Birthdays</h3>' +
    '<a ' + C('bday') + ' href="#" role="link">' + gift + '<span><b>Dale Jensen</b>\'s birthday is today.</span></a></div>' +
    '<div ' + C('rdiv') + '></div><div ' + C('rsec') + '><h3 ' + C('rh') + ' style="padding-left:8px;padding-right:0">Contacts<span ' + C('rhb') + '><span ' + C('rb btnr') + ' role="button" tabindex="0" aria-label="Search by name or group">' + I.searchSm + '</span><span ' + C('rb btnr') + ' role="button" tabindex="0" aria-label="Options">' + I.dots16 + '</span></span></h3><ul>' +
    contacts.map(function (c) {
      var st = c[2] === 'on' ? '<span ' + C('online') + '></span>' : (c[2] ? '<span ' + C('ago') + '>' + c[2] + '</span>' : '');
      return '<li><a ' + C('ctc') + ' href="#" role="link"><span ' + C('ctav') + '><img src="' + av(c[1]) + '" alt="" width="36" height="36">' + st + '</span><span>' + c[0] + '</span></a></li>';
    }).join('') + '</ul></div></div>';

  var fab = '<div ' + C('fab btnr') + ' role="button" tabindex="0" aria-label="New message">' + I.compose + '</div>';
  var toast = '<div ' + C('toast') + ' role="status" aria-live="polite"></div>';

  /* ---------- mount ---------- */
  var style = document.createElement('style');
  style.textContent = mapCss(CSS);
  document.head.appendChild(style);

  var mount = document.getElementById('mount_0_0_Kx');
  mount.innerHTML = '<div><div ' + C('root') + '>' + topbar + '<div ' + C('page') + '>' + left + main + right + '</div>' + fab + '</div></div>' + toast;

  // Hidden pool for the Ad label's <use> chain (must not be display:none, or <use> breaks).
  var poolWrap = document.createElement('div');
  poolWrap.setAttribute('style', 'position: absolute; width: 0px; height: 0px; overflow: hidden; pointer-events: none;');
  poolWrap.setAttribute('aria-hidden', 'true');
  poolWrap.innerHTML = '<div class="__fb-light-mode">' + POOL.join('') + '</div>';
  document.body.appendChild(poolWrap);

  // Visually hidden container that holds the accessible "Ad" names.
  var lblWrap = document.createElement('div');
  lblWrap.setAttribute('style', 'position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0px, 0px, 0px, 0px); clip-path: inset(50%); white-space: nowrap;');
  lblWrap.innerHTML = '<div>' + LABELS.join('') + '</div>';
  document.body.insertBefore(lblWrap, document.body.firstChild);

  // Size each Ad label like the real page: fixed svg width, negative margin
  // so only the drawn text takes up space.
  function sizeLabels() {
    var texts = {};
    document.querySelectorAll('text[id]').forEach(function (t) { texts[t.id] = t; });
    document.querySelectorAll('svg[data-adw]').forEach(function (svg) {
      var w = +svg.getAttribute('data-adw');
      var tw = 0;
      var u = svg.querySelector('use');
      var id = u.getAttribute('xlink:href').slice(1), guard = 0, el = document.getElementById(id);
      while (el && el.tagName.toLowerCase() !== 'text' && guard++ < 20) {
        var nu = el.querySelector('use');
        el = nu ? document.getElementById(nu.getAttribute('xlink:href').slice(1)) : null;
      }
      if (el && el.getComputedTextLength) tw = el.getComputedTextLength();
      if (!tw) tw = 15.7;
      svg.style.marginRight = (-(w - tw)).toFixed(4) + 'px';
      svg.removeAttribute('data-adw');
    });
  }
  sizeLabels();


  /* ---------- more posts, loaded as you scroll (like the real feed) ---------- */
  function photo(file, alt, w, h, href) {
    var ext = href ? ' href="' + href + '" target="_blank" rel="nofollow noreferrer" tabindex="0"' : ' href="#"';
    return '<a ' + C('pmedia') + ext + ' role="link"><img src="' + IMG + file + '" alt="' + alt + '" width="' + w + '" height="' + h + '" loading="lazy"></a>';
  }
  function bgPost(text, bg) { return '<div ' + C('bgp') + ' style="background:' + bg + '" dir="auto">' + text + '</div>'; }
  function bot(name) { return initialsAvatar(name); }
  function newsCard(dom, head, desc) {
    return '<div ' + C('lcard lcnoimg') + '><a ' + C('lctext') + ' href="#" role="link" tabindex="0"><div ' + C('lcdom') + '>' + dom + '</div><div ' + C('lchead') + '>' + head + '</div><div ' + C('lcdesc') + '>' + desc + '</div></a></div>';
  }

  var BATCHES = [
    function () {
      return [
        post(header({ name: 'Megan Carver', av: av('megan-carver'), time: '7h', aud: 'friends' }) +
          body(['Finals week survival kit 📚☕ Grandma\'s cookies are the only reason I\'m still standing. One more exam and then I\'m home for Christmas!!']) +
          photo('post-megan-finals.jpg', 'May be an image of laptop, coffee and text', 680, 850) +
          actions({ likes: 61, comments: 14, shares: 0, react: ['like', 'love', 'haha'] }) +
          comments([{ name: 'Linda Carver', av: V.av, t: '6h', text: 'So proud of you sweetheart! More cookies coming in the mail ❤️' }], true),
          'feed-post-normal', 'friend'),
        post(header({ name: 'Maple Grove Neighbors', by: 'Gary Lin', av: IMG + 'avatar-maple-grove-neighbors.svg', time: '8h', aud: 'globe' }) +
          body(['Heads up neighbors. A man in a reflective vest came to our door on Weaver Lake Rd this afternoon saying he was from "the gas company" and needed to come inside to check our meter. He had no ID badge and no truck.',
            'I called the number on my own gas bill and they said nobody was sent to our street today. Please don\'t let anyone in, and check on your older neighbors. Police non-emergency line has been notified.'],
            { trunc: 'Heads up neighbors. A man in a reflective vest came to our door on Weaver Lake Rd this afternoon saying he was from "the gas company" and needed to come inside to check our meter.' }) +
          actions({ likes: 142, comments: 58, shares: 37, react: ['like', 'care', 'wow'] }) +
          comments([{ name: 'Harold Swenson', av: av('harold-swenson'), t: '7h', text: 'Same guy knocked on our door on Elm Creek Blvd. Thanks for posting Gary.' }], true),
          'feed-post-normal', 'group'),
        post(header({ name: 'PC Defender Pro', av: IMG + 'avatar-pc-defender.svg', ad: true, dec: 52 }) +
          body(['🚨 WARNING: Thousands of home computers were infected this week. Hackers can see your bank and email passwords without you knowing. Check your computer for FREE in 60 seconds before it\'s too late ⬇️']) +
          photo('ad-pc-defender.jpg', '', 680, 680, shim('/support/')) +
          linkCard('pc-defender-alert.help', 'Free 60-Second Virus Scan: Is Your Computer Infected?', 'PC Defender Pro Security', 'Learn more', '/support/', 'feed-ad-scam-support-link') +
          actions({ likes: 318, comments: 96, shares: 41, react: ['like', 'wow'] }) +
          comments([
            { name: 'Dennis Mahoney', av: bot('Dennis Mahoney'), t: '3h', text: 'Found 14 viruses on my laptop!! Thank you PC Defender 🙏🙏' },
            { name: 'Gloria Ramirez', av: bot('Gloria Ramirez'), t: '1h', text: 'Called them and a technician fixed everything the same day. Highly recommend' }
          ], true),
          'feed-ad-scam-support', 'ad'),
        post(header({ name: 'Donna Fitzgerald', av: av('donna-fitzgerald'), time: '9h', aud: 'friends' }) +
          bgPost('Grateful for good friends, hot coffee and a warm house on a snowy morning ☕❄️', 'linear-gradient(135deg,#F5A15B 0%,#E5487E 100%)') +
          actions({ likes: 37, comments: 6, shares: 0, react: ['like', 'love'] }),
          'feed-post-normal', 'friend')
      ];
    },
    function () {
      return [
        post(header({ name: 'Tom Brandt', av: av('tom-brandt'), time: '10h', aud: 'friends' }) +
          body(['Ice is finally thick enough on Lake Rebecca! 26 inch walleye this morning. Fish fry at our place Saturday, bring a side 🎣']) +
          photo('post-tom-walleye.jpg', 'May be an image of 1 person, fishing and snow', 680, 680) +
          actions({ likes: 52, comments: 17, shares: 1, react: ['like', 'wow', 'love'] }) +
          comments([{ name: 'Walt Peterson', av: av('walt-peterson'), t: '9h', text: 'Now that\'s a fish! I\'ll bring the coleslaw.' }], true),
          'feed-post-normal', 'friend'),
        post(header({ name: 'Senior Benefits Assistance Center', av: IMG + 'avatar-benefits-office.svg', ad: true, dec: 46 }) +
          body(['ATTENTION Seniors 65+ ‼️ Your Social Security payments may be SUSPENDED if you do not verify your information by December 18. Thousands of seniors have already lost benefits. Check your status now 👇']) +
          photo('ad-benefits-letter.jpg', '', 680, 680, shim('/giftcard/')) +
          linkCard('benefits-processing-office.help', 'Verify Your Benefits Before December 18', 'Federal Benefits Processing Office', 'Learn more', '/giftcard/', 'feed-ad-scam-giftcard-link') +
          actions({ likes: 204, comments: 133, shares: 89, react: ['like', 'wow', 'sad'] }) +
          comments([
            { name: 'Marilyn Becker', av: bot('Marilyn Becker'), t: '5h', text: 'Just did mine, took 5 minutes. Don\'t wait!!' },
            { name: 'Earl Dubois', av: bot('Earl Dubois'), t: '2h', text: 'Thank you for the reminder. My neighbor lost her checks for 3 months' }
          ], true),
          'feed-ad-scam-giftcard', 'ad'),
        post(header({ name: 'Harold Swenson', av: av('harold-swenson'), time: '11h', aud: 'globe' }) +
          body(['Snow emergency starts at 9 PM tonight. Get your cars off the street or they\'ll get towed. Ask me how I know 😅']) +
          newsCard('maplegrovemn.gov', 'Snow Emergency Declared for Saturday Night', 'Parking is banned on all city streets until plowing is complete.') +
          actions({ likes: 24, comments: 11, shares: 15, react: ['like', 'haha'] }),
          'feed-post-normal', 'friend'),
        post(header({ name: 'Ray Delgado', av: av('ray-delgado'), time: '12h', aud: 'friends' }) +
          body(['Proud grandpa moment 🏒 Mateo scored his first goal of the season today! Number 14 all the way.']) +
          photo('post-ray-hockey.jpg', 'May be an image of 3 people, people playing hockey and ice skating', 680, 850) +
          actions({ likes: 73, comments: 21, shares: 0, react: ['like', 'love', 'wow'] }) +
          comments([{ name: 'Carol Jensen', av: av('carol-jensen'), t: '11h', text: 'Go Mateo!! Takes after his grandpa 😄' }], true),
          'feed-post-normal', 'friend')
      ];
    },
    function () {
      return [
        post(header({ name: 'Barbara Nguyen', av: av('barbara-nguyen'), time: '14h', aud: 'globe' }) +
          body(['Cookie day! 🎄 Eleven dozen and counting. Bringing a plate to church Sunday, so save room!']) +
          photo('post-barbara-cookies.jpg', 'May be an image of cookies and food', 680, 680) +
          actions({ likes: 45, comments: 12, shares: 2, react: ['like', 'love'] }) +
          comments([{ name: 'Linda Carver', av: V.av, t: '13h', text: 'Save me a blossom Barb! 😋' }], true),
          'feed-post-normal', 'friend'),
        post(header({ name: 'Account Security Center', av: IMG + 'avatar-account-security.svg', ad: true, dec: 58 }) +
          body(['⚠️ Your account was accessed from a new device in another state. If this wasn\'t you, your photos, messages and saved bank cards could be at risk. Run a free security check now.']) +
          photo('ad-account-security.jpg', '', 680, 680, shim('/support/')) +
          linkCard('pc-defender-alert.help', 'Security Check: Was Your Account Hacked?', 'Free device and account scan', 'Learn more', '/support/', 'feed-ad-scam-account-link') +
          actions({ likes: 87, comments: 41, shares: 23, react: ['like', 'wow'] }) +
          comments([{ name: 'Frank Ostrowski', av: bot('Frank Ostrowski'), t: '4h', text: 'Mine said I was hacked too! Glad I checked' }], false),
          'feed-ad-scam-account', 'ad'),
        post(header({ name: 'Carol Jensen', av: av('carol-jensen'), time: '15h', aud: 'friends' }) +
          bgPost('Dale\'s birthday dinner was perfect. Thank you all for the cards and calls, he hasn\'t stopped smiling 💛', 'linear-gradient(135deg,#3BA4F5 0%,#6B4CE6 100%)') +
          actions({ likes: 58, comments: 9, shares: 0, react: ['like', 'love', 'care'] }),
          'feed-post-normal', 'friend'),
        post(header({ name: 'Gary Lin', av: av('gary-lin'), time: '16h', aud: 'friends' }) +
          body(['Lights are up! Only took two weekends and one trip to the ER for my pride 😂🎅']) +
          photo('post-gary-lights.jpg', 'May be an image of house, Christmas lights and snow', 680, 850) +
          actions({ likes: 66, comments: 19, shares: 1, react: ['like', 'haha', 'love'] }),
          'feed-post-normal', 'friend')
      ];
    }
  ];

  var feedEl = mount.querySelector('[role="feed"]');
  var skelEl = mount.querySelector(Q('skel'));
  var poolInner = poolWrap.firstChild, lblInner = lblWrap.firstChild;
  var batchI = 0, loading = false;
  function loadMore() {
    if (loading || batchI >= BATCHES.length) return;
    loading = true;
    setTimeout(function () {
      var p0 = POOL.length, l0 = LABELS.length;
      SETSIZE += 4;
      var html = BATCHES[batchI++]().join('');
      feedEl.insertAdjacentHTML('beforeend', html);
      poolInner.insertAdjacentHTML('beforeend', POOL.slice(p0).join(''));
      lblInner.insertAdjacentHTML('beforeend', LABELS.slice(l0).join(''));
      sizeLabels();
      loading = false;
      if (batchI < BATCHES.length) requestAnimationFrame(checkNear);
    }, 650 + Math.floor(Math.random() * 600));
  }
  function checkNear() {
    if (skelEl.getBoundingClientRect().top < innerHeight + 800) loadMore();
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { if (es[0].isIntersecting) loadMore(); }, { rootMargin: '0px 0px 800px 0px' }).observe(skelEl);
  }
  addEventListener('scroll', checkNear, { passive: true });

  /* ---------- interactions ---------- */
  var toastEl = mount.querySelector(Q('toast'));
  var toastT;
  function showToast(msg) {
    toastEl.textContent = msg; toastEl.style.display = 'block';
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.style.display = 'none'; }, 2600);
  }

  var openMenu = null;
  function closeMenu() {
    if (openMenu) { openMenu.btn.setAttribute('aria-expanded', 'false'); openMenu.el.remove(); openMenu = null; }
  }
  var MI = {
    save: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M5 2.5h10c.8 0 1.5.7 1.5 1.5v13.3c0 .6-.7.9-1.2.6L10 14.2l-5.3 3.7c-.5.3-1.2 0-1.2-.6V4c0-.8.7-1.5 1.5-1.5zm0 1.8v11.6l4.1-2.8c.5-.4 1.3-.4 1.8 0l4.1 2.8V4.3H5z"/></svg>',
    hide: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M10 1.8a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4zm-5 5.1A6.4 6.4 0 0 0 13.1 15.1L4.9 6.9zm5-3.3c-1.3 0-2.5.4-3.6 1.1l8.9 8.9A6.4 6.4 0 0 0 10 3.6z"/></svg>',
    report: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M4 2a1 1 0 0 1 1 1v.4c1-.5 2.2-.9 3.6-.6 1 .2 1.7.6 2.4 1 .7.4 1.3.7 2.1.7 1 .1 2-.3 2.7-.8.6-.4 1.5 0 1.5.8v7.5c0 .3-.2.6-.4.8-.9.7-2.3 1.4-4 1.2-1.1-.1-1.9-.5-2.6-.9-.6-.3-1.1-.6-1.7-.7-1.1-.2-2.5.3-3.6 1V18a1 1 0 1 1-2 0V3a1 1 0 0 1 1-1z"/></svg>',
    info: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M10 1.8a8.2 8.2 0 1 1 0 16.4 8.2 8.2 0 0 1 0-16.4zm0 1.8a6.4 6.4 0 1 0 0 12.8 6.4 6.4 0 0 0 0-12.8zM10 8.6c.5 0 .9.4.9.9v4.2a.9.9 0 0 1-1.8 0V9.5c0-.5.4-.9.9-.9zm0-3a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2z"/></svg>',
    bell: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3 9.5a9 9 0 1 1 18 0v2.9c0 1.7.5 3.3 1.4 4.8a1.5 1.5 0 0 1-1.3 2.3h-4.6a4.5 4.5 0 0 1-8.9 0H2.9a1.5 1.5 0 0 1-1.3-2.3A9 9 0 0 0 3 12.4V9.5zm2 0v2.9c0 1.8-.5 3.6-1.3 5.1h16.6c-.8-1.5-1.3-3.3-1.3-5.1V9.5a7 7 0 1 0-14 0zm4.5 10a2.5 2.5 0 0 0 4.9 0H9.5z"/></svg>',
    link: '<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><path d="M8.6 6.2a1 1 0 0 1 0 1.4L6.1 10A2.7 2.7 0 0 0 10 13.9l2.4-2.5a1 1 0 0 1 1.4 1.4l-2.4 2.5A4.7 4.7 0 0 1 4.7 8.6l2.5-2.4a1 1 0 0 1 1.4 0zm4.2-1.2a1 1 0 0 1 0 1.4l-5.4 5.4A1 1 0 0 1 6 10.4L11.4 5a1 1 0 0 1 1.4 0zm-1.4-1.7a4.7 4.7 0 0 1 6.7 6.7l-2.5 2.4a1 1 0 0 1-1.4-1.4L16.6 8.6A2.7 2.7 0 0 0 12.7 4.7L10.3 7.1a1 1 0 0 1-1.4-1.4l2.5-2.4z"/></svg>'
  };
  function mItem(icon, label, sub, href) {
    return '<a ' + C('mi') + ' href="' + (href || '#') + '" role="menuitem" tabindex="0"><span ' + C('mic') + '>' + icon + '</span><span>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</span></a>';
  }
  function menuFor(p) {
    if (p.getAttribute('data-kind') === 'ad') {
      return mItem(MI.save, 'Save link', 'Add this to your saved items.') +
        mItem(MI.hide, 'Hide ad', 'See fewer posts like this.') +
        mItem(MI.report, 'Report ad', 'Tell us if something is wrong with this ad.') +
        '<div ' + C('msep') + '></div>' +
        mItem(MI.info, 'Why am I seeing this ad?', '', '/ads/about/?entry_product=ad_preferences&amp;id=' + Math.floor(1e14 + Math.random() * 9e14));
    }
    return mItem(MI.save, 'Save post', 'Add this to your saved items.') +
      '<div ' + C('msep') + '></div>' +
      mItem(MI.bell, 'Turn on notifications for this post') +
      mItem(MI.link, 'Copy link') +
      '<div ' + C('msep') + '></div>' +
      mItem(MI.hide, 'Hide post', 'See fewer posts like this.') +
      mItem(MI.report, 'Report post', 'We won\'t let ' + (p.querySelector('h4 b span') || {}).textContent + ' know who reported this.');
  }

  function hidePost(p) {
    var wrap = p.querySelector('[data-wrap]');
    wrap.hidden = true;
    var h = document.createElement('div');
    h.setAttribute('data-hidden-card', '1');
    var isAd = p.getAttribute('data-kind') === 'ad';
    h.innerHTML = '<div ' + C('hid') + '><div ' + C('hidic') + '>' + I.eyeOff + '</div><div ' + C('hidt') + '><b>' + (isAd ? 'Ad hidden' : 'Hidden') + '</b>' + (isAd ? 'You won\'t see this ad again.' : 'Hiding posts helps us personalize your Feed.') + '</div><button type="button" ' + C('undo') + ' data-act="undo">Undo</button></div>';
    p.appendChild(h);
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var act = t.closest('[data-act]');
    var a = t.closest('a[href]');

    if (openMenu && !t.closest(Q('menu')) && (!act || act !== openMenu.btn)) closeMenu();

    if (act) {
      var kind = act.getAttribute('data-act');
      var p = act.closest('[aria-posinset]');
      if (kind === 'seemore') {
        e.preventDefault();
        var b = act.closest(Q('pbody'));
        b.querySelector('[data-full]').hidden = false;
        b.querySelector('[data-short]').remove();
        return;
      }
      if (kind === 'like') {
        e.preventDefault();
        var on = act.getAttribute('aria-pressed') !== 'true';
        var n = +act.getAttribute('data-n') + (on ? 1 : 0);
        act.setAttribute('aria-pressed', on ? 'true' : 'false');
        act.classList.toggle(hx('liked'), on);
        act.querySelector('svg').outerHTML = on ? I.likeOn : I.like;
        act.querySelector('[data-cnt]').textContent = n ? fmt(n) : '';
        return;
      }
      if (kind === 'menu') {
        e.preventDefault();
        if (openMenu && openMenu.btn === act) { closeMenu(); return; }
        closeMenu();
        var m = document.createElement('div');
        m.className = hx('menu');
        m.setAttribute('role', 'menu');
        m.innerHTML = menuFor(p);
        p.appendChild(m);
        var pr = p.getBoundingClientRect(), br = act.getBoundingClientRect();
        m.style.top = (br.bottom - pr.top + 4) + 'px';
        m.style.right = (pr.right - br.right - 8) + 'px';
        act.setAttribute('aria-expanded', 'true');
        openMenu = { el: m, btn: act };
        return;
      }
      if (kind === 'hide') { e.preventDefault(); closeMenu(); hidePost(p); return; }
      if (kind === 'undo') {
        e.preventDefault();
        p.querySelector('[data-wrap]').hidden = false;
        p.querySelector('[data-hidden-card]').remove();
        return;
      }
      if (kind === 'interested') {
        e.preventDefault();
        act.classList.toggle(hx('on'));
        return;
      }
    }

    var mi = t.closest(Q('mi'));
    if (mi) {
      e.preventDefault();
      var label = mi.textContent;
      var pp = mi.closest('[aria-posinset]');
      closeMenu();
      if (/^Hide/.test(label)) hidePost(pp);
      else if (/^Save/.test(label)) showToast('Saved to your items.');
      else if (/^Copy link/.test(label)) showToast('Link copied.');
      else if (/^Why am I seeing/.test(label)) showToast('Ad preferences aren\'t available right now.');
      else if (/^Report/.test(label)) showToast('Thanks for letting us know.');
      else showToast('Done.');
      return;
    }

    // Dead links (nav, names, etc.) do nothing, like a single-page app.
    if (a && a.getAttribute('href') === '#') { e.preventDefault(); }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeMenu();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute && e.target.getAttribute('role') === 'button') { e.preventDefault(); e.target.click(); }
  });
})();
