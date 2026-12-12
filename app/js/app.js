/*
 * Invidious TV – minimal, anonymous, search-only TV client.
 * Plain ES5 on purpose: runs on old Tizen TV web runtimes (2015+) as well as new ones.
 * No accounts, no cookies, no history, no recommendations, no autoplay.
 * The only thing persisted is which Invidious instance you picked.
 */
(function () {
  'use strict';

  /* ------------------------------------------------------------ config */
  var DEFAULT_INSTANCES = [
    'https://yewtu.be',
    'https://inv.nadeko.net',
    'https://invidious.nerdvpn.de',
    'https://invidious.privacyredirect.com',
    'https://yt.artemislena.eu',
    'https://invidious.f5.si'
  ];
  var INSTANCE_LIST_URL = 'https://api.invidious.io/instances.json?sort_by=type,health';
  var HAS_TIZEN = typeof window.tizen !== 'undefined';

  /* ------------------------------------------------------------ utils */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined) { e.textContent = text; }
    return e;
  }
  function clamp(n, a, b) { return n < a ? a : (n > b ? b : n); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtTime(s) {
    if (!isFinite(s) || s < 0) { s = 0; }
    s = Math.floor(s);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h > 0 ? h + ':' + pad2(m) + ':' + pad2(sec) : m + ':' + pad2(sec);
  }
  function fmtCount(n) {
    if (typeof n !== 'number' || isNaN(n)) { return ''; }
    var v, u = '';
    if (n >= 1e9) { v = n / 1e9; u = 'B'; } else if (n >= 1e6) { v = n / 1e6; u = 'M'; } else if (n >= 1e3) { v = n / 1e3; u = 'K'; } else { v = n; }
    var s = (v >= 100 || u === '') ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
    return s + u + ' views';
  }
  function fmtNum(n) {
    if (typeof n !== 'number' || isNaN(n)) { return ''; }
    var v, u = '';
    if (n >= 1e9) { v = n / 1e9; u = 'B'; } else if (n >= 1e6) { v = n / 1e6; u = 'M'; } else if (n >= 1e3) { v = n / 1e3; u = 'K'; } else { v = n; }
    return ((v >= 100 || u === '') ? String(Math.round(v)) : String(Math.round(v * 10) / 10)) + u;
  }
  function hostOf(url) { return url.replace(/^https?:\/\//, '').replace(/\/.*$/, ''); }
  function normBase(u) {
    u = (u || '').replace(/^\s+|\s+$/g, '');
    if (!u) { return ''; }
    if (!/^https?:\/\//i.test(u)) { u = 'https://' + u; }
    return u.replace(/\/+$/, '');
  }
  var store = {
    get: function (k) { try { return window.localStorage.getItem('invtv.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem('invtv.' + k, v); } catch (e) { /* ignore */ } }
  };
  function parseJSON(s, fallback) { try { var v = JSON.parse(s); return v === null ? fallback : v; } catch (e) { return fallback; } }

  var toastTimer = null;
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, ms || 3000);
  }
  function spin(on) { $('spin').className = on ? 'on' : ''; }

  function getJSON(url, timeout, cb) {
    var x = new XMLHttpRequest(), done = false, t;
    function fin(err, data) {
      if (done) { return; }
      done = true;
      clearTimeout(t);
      cb(err, data);
    }
    t = setTimeout(function () { try { x.abort(); } catch (e) { /* ignore */ } fin('timeout'); }, timeout);
    x.onreadystatechange = function () {
      if (x.readyState !== 4) { return; }
      if (x.status >= 200 && x.status < 300) {
        var d;
        try { d = JSON.parse(x.responseText); } catch (e) { return fin('bad json'); }
        if (d && d.error) { return fin('api error: ' + d.error); }
        fin(null, d);
      } else {
        fin('http ' + x.status);
      }
    };
    try { x.open('GET', url, true); x.send(); } catch (e) { fin('request failed'); }
  }


  /* ---- SponsorBlock config + a small SHA-256 (ASCII input) for its k-anonymity lookup ---- */
  var SB_API = (function () { try { return window.localStorage.getItem('invtv.sbapi'); } catch (e) { return null; } })() || 'https://sponsor.ajay.app';
  var SB_CATS = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro'];
  var SB_NAMES = { sponsor: 'sponsor', selfpromo: 'self-promo', interaction: 'reminder', intro: 'intro', outro: 'outro' };
  var SB_COLORS = { sponsor: '#00d400', selfpromo: '#ffff00', interaction: '#cc00ff', intro: '#00ffff', outro: '#3a6bff' };
  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function sha256hex(str) {
    var bytes = [], i, j;
    for (i = 0; i < str.length; i++) { bytes.push(str.charCodeAt(i) & 0xff); }
    var bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) { bytes.push(0); }
    bytes.push(0, 0, 0, 0, (bitLen >>> 24) & 255, (bitLen >>> 16) & 255, (bitLen >>> 8) & 255, bitLen & 255);
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (i = 0; i < bytes.length; i += 64) {
      var w = [];
      for (j = 0; j < 16; j++) { w[j] = (bytes[i + j * 4] << 24) | (bytes[i + j * 4 + 1] << 16) | (bytes[i + j * 4 + 2] << 8) | bytes[i + j * 4 + 3]; }
      for (j = 16; j < 64; j++) {
        var s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
        var s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
        w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (j = 0; j < 64; j++) {
        var t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[j] + w[j]) | 0;
        var t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    var out = '';
    for (i = 0; i < 8; i++) { out += ('00000000' + (h[i] >>> 0).toString(16)).slice(-8); }
    return out;
  }

  /* ------------------------------------------------------------ instances */
  var instance = normBase(store.get('instance')) || DEFAULT_INSTANCES[0];
  var customInstances = parseJSON(store.get('custom'), []);
  var fetchedInstances = null;

  function setInstance(base) {
    instance = base;
    store.set('instance', base);
    updateInstLabel();
  }
  function updateInstLabel() { $('inst-label').textContent = 'via ' + hostOf(instance); }
  function instanceList() {
    var out = [], seen = {};
    function add(u) { u = normBase(u); if (u && !seen[u]) { seen[u] = 1; out.push(u); } }
    add(instance);
    for (var i = 0; i < customInstances.length; i++) { add(customInstances[i]); }
    var rest = fetchedInstances && fetchedInstances.length ? fetchedInstances : DEFAULT_INSTANCES;
    for (var j = 0; j < rest.length; j++) { add(rest[j]); }
    return out;
  }

  /* GET an API path; if the current instance fails, quietly try a few others. */
  function api(path, cb) {
    var list = instanceList().slice(0, 4);
    (function next(i) {
      if (i >= list.length) { return cb('unreachable'); }
      getJSON(list[i] + path, 12000, function (err, data) {
        if (err) { return next(i + 1); }
        if (list[i] !== instance) {
          setInstance(list[i]);
          toast('Switched to ' + hostOf(list[i]));
        }
        cb(null, data, list[i]);
      });
    })(0);
  }

  /* ------------------------------------------------------------ screens */
  var screens = {}, cur = null, curName = '';
  function go(name, arg) {
    if (cur && cur.hide) { cur.hide(); }
    if (cur) { cur.el.classList.remove('on'); }
    cur = screens[name];
    curName = name;
    cur.el.classList.add('on');
    if (cur.show) { cur.show(arg); }
  }
  function setF(node, on) { if (on) { node.classList.add('f'); } else { node.classList.remove('f'); } }

  function exitApp() {
    try { window.tizen.application.getCurrentApplication().exit(); } catch (e) { /* not on TV */ }
  }

  /* ============================================================ SEARCH */
  var S = { idx: 0, items: null };
  screens.search = {
    el: $('s-search'),
    show: function () {
      S.items = [$('q'), $('go'), $('fol'), $('cfg')];
      updateInstLabel();
      updateFollowLabel();
      S.focus(0);
    },
    hide: function () { $('q').blur(); }
  };
  S.focus = function (i) {
    S.idx = clamp(i, 0, S.items.length - 1);
    for (var k = 0; k < S.items.length; k++) { setF(S.items[k], k === S.idx); }
    if (S.idx === 0) { $('q').focus(); } else { $('q').blur(); }
  };
  screens.search.key = function (k) {
    if (k === 'left') { S.focus(S.idx - 1); return true; }
    if (k === 'right') { S.focus(S.idx + 1); return true; }
    if (k === 'up' || k === 'down') { return true; }
    if (k === 'done') { doSearch($('q').value); return true; }
    if (k === 'cancel') { $('q').blur(); return true; }
    if (k === 'enter') {
      if (S.idx === 0) {
        if (HAS_TIZEN) { return false; } /* Enter opens the TV's own keyboard */
        doSearch($('q').value);
        return true;
      }
      if (S.idx === 1) { doSearch($('q').value); } else if (S.idx === 2) { openFollows(); } else { go('settings'); }
      return true;
    }
    if (k === 'back') {
      var now = new Date().getTime();
      if (now - (S.lastBack || 0) < 2500) { exitApp(); } else { S.lastBack = now; toast('Press BACK again to exit'); }
      return true;
    }
    return false;
  };

  /* ============================================================ FOLLOWING (stored on this TV only) */
  var follows = parseJSON(store.get('follows'), []);
  if (!(follows instanceof Array)) { follows = []; }
  function followIndex(id) {
    for (var i = 0; i < follows.length; i++) { if (follows[i].id === id) { return i; } }
    return -1;
  }
  function updateFollowLabel() { $('fol').textContent = 'Following' + (follows.length ? ' (' + follows.length + ')' : ''); }
  function saveFollows() { store.set('follows', JSON.stringify(follows)); updateFollowLabel(); }
  function toggleFollow(ch) {
    if (!ch || !ch.id) { return false; }
    var i = followIndex(ch.id), now;
    if (i >= 0) { follows.splice(i, 1); now = false; toast('Unfollowed ' + (ch.name || 'channel')); }
    else { follows.push({ id: ch.id, name: ch.name || ch.id, av: ch.av || '' }); now = true; toast('Following ' + (ch.name || 'channel')); }
    saveFollows();
    return now;
  }

  /* Channel avatars: only ever loaded through the instance (relative path, or a ggpht URL rewritten to the
     instance's /ggpht proxy). Anything else would contact a third party, so a letter is shown instead. */
  function proxiedAvatar(thumbs, base) {
    if (!thumbs || !thumbs.length) { return ''; }
    var best = thumbs[0], i;
    for (i = 1; i < thumbs.length; i++) {
      if (Math.abs((thumbs[i].width || 0) - 176) < Math.abs((best.width || 0) - 176)) { best = thumbs[i]; }
    }
    var url = best.url || '';
    if (url.indexOf('//') === 0) { url = 'https:' + url; }
    var m = /^https?:\/\/([^\/]+)(\/.*)$/.exec(url);
    if (!m) { return url.charAt(0) === '/' ? url : ''; }
    if (m[1] === hostOf(base)) { return m[2]; }
    if (/(^|\.)ggpht\.com$/.test(m[1])) { return '/ggpht' + m[2]; }
    return '';
  }

  /* ============================================================ RESULTS (search results, a channel's videos, or the Following list) */
  var TYPES = [['all', 'Videos & channels'], ['video', 'Videos'], ['channel', 'Channels']];
  var SORTS = [['', 'Relevance'], ['upload_date', 'Newest'], ['view_count', 'Most viewed'], ['rating', 'Top rated']];
  var DATES = [['', 'Any time'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year']];
  var DURS = [['', 'Any length'], ['short', 'Under 4 min'], ['medium', '4–20 min'], ['long', 'Over 20 min']];
  var CH_SORTS = [['newest', 'Newest'], ['popular', 'Popular'], ['oldest', 'Oldest']];
  var FILTERS = [TYPES, SORTS, DATES, DURS];
  var BAR_ALL = ['newsearch', 'f-type', 'f-sort', 'f-date', 'f-dur', 'f-follow', 'f-csort'];
  var genCounter = 0;

  function newR(mode) {
    return { mode: mode, query: '', ch: null, page: 0, cont: '', paged: false, items: [], seen: {}, loading: false, more: true,
      idx: 0, zone: 'grid', bar: 0, cols: 4, ty: 0, gen: ++genCounter, f: [0, 0, 0, 0], cs: 0, status: '', dead: false };
  }
  var R = newR('search');
  var navStack = []; /* lists we came from, so Back unwinds search -> channel -> video -> channel ... */

  function barIds() {
    if (R.mode === 'search') { return ['newsearch', 'f-type', 'f-sort', 'f-date', 'f-dur']; }
    if (R.mode === 'channel') { return ['newsearch', 'f-follow', 'f-csort']; }
    return ['newsearch'];
  }
  function applyFocus() {
    var ids = barIds(), k;
    for (k = 0; k < BAR_ALL.length; k++) { setF($(BAR_ALL[k]), R.zone === 'bar' && ids[R.bar] === BAR_ALL[k]); }
    var cs = cards();
    if (cs[R.idx]) { setF(cs[R.idx], R.zone === 'grid'); }
  }
  function renderBar() {
    var ids = barIds(), k;
    for (k = 0; k < BAR_ALL.length; k++) { $(BAR_ALL[k]).style.display = ids.indexOf(BAR_ALL[k]) >= 0 ? '' : 'none'; }
    $('newsearch').textContent = R.mode === 'search' ? '◀ New search' : '◀ Back';
    $('f-type').textContent = TYPES[R.f[0]][1];
    $('f-sort').textContent = SORTS[R.f[1]][1];
    $('f-date').textContent = DATES[R.f[2]][1];
    $('f-dur').textContent = DURS[R.f[3]][1];
    if (R.mode === 'channel') {
      $('f-follow').textContent = followIndex(R.ch.id) >= 0 ? '★ Following' : '☆ Follow';
      $('f-csort').textContent = CH_SORTS[R.cs][1];
    }
    R.bar = clamp(R.bar, 0, ids.length - 1);
    applyFocus();
  }
  function renderTitle() {
    var t = $('r-title'), main = '', hint = '', i;
    if (R.mode === 'search') {
      main = '“' + R.query + '”';
      for (i = 0; i < R.items.length; i++) { if (R.items[i].type === 'channel') { hint = 'RED on a channel or video = follow'; break; } }
    } else if (R.mode === 'channel') {
      main = R.ch.name + (typeof R.ch.sub === 'number' ? '  ·  ' + fmtNum(R.ch.sub) + ' subscribers' : '');
    } else {
      main = 'Following';
      hint = 'RED = unfollow';
    }
    t.textContent = main;
    if (hint) { var h = el('span', 'hint2', hint); t.appendChild(h); }
  }
  function setStatus(r, msg) { r.status = msg; if (r === R) { $('r-status').textContent = msg; } }

  /* rebuild the whole grid from R.items (used when (re)entering a list) */
  function renderAll() {
    var g = $('grid'), i;
    g.innerHTML = '';
    for (i = 0; i < R.items.length; i++) { appendCard(R.items[i], i); }
    $('r-status').textContent = R.status || '';
    renderTitle();
    renderBar();
    var tr = 'translateY(' + (-R.ty) + 'px)';
    g.style.webkitTransform = tr; g.style.transform = tr;
  }

  function doSearch(q, keepFilters) {
    q = (q || '').replace(/^\s+|\s+$/g, '');
    if (!q) { toast('Type something to search'); return; }
    var f = keepFilters ? R.f : [0, 0, 0, 0], bar = keepFilters ? R.bar : 0;
    R.dead = true;
    if (!keepFilters) { navStack = []; }
    R = newR('search');
    R.f = f; R.bar = bar; R.query = q; R.zone = keepFilters ? 'bar' : 'grid';
    renderAll();
    go('results');
    loadMore();
  }

  function openFollows() {
    R.dead = true; navStack = [];
    R = newR('follows');
    var list = follows.slice().sort(function (a, b) { return (a.name || '').toLowerCase() < (b.name || '').toLowerCase() ? -1 : 1; }), i;
    for (i = 0; i < list.length; i++) {
      R.items.push({ type: 'channel', author: list[i].name, authorId: list[i].id, _av: list[i].av, _base: instance });
    }
    R.more = false;
    R.zone = R.items.length ? 'grid' : 'bar';
    R.status = R.items.length ? '' : 'You aren’t following any channels yet. Open a channel and choose ☆ Follow, or press RED on a channel or video.';
    renderAll();
    go('results');
  }

  function openChannel(ch) {
    if (!ch || !ch.id) { return; }
    navStack.push(R);
    if (navStack.length > 20) { navStack.shift(); }
    R = newR('channel');
    R.ch = { id: ch.id, name: ch.name || 'Channel', av: ch.av || '', sub: null };
    renderAll();
    go('results');
    loadMore();
    loadChannelInfo(R);
  }

  function loadChannelInfo(r) {
    api('/api/v1/channels/' + encodeURIComponent(r.ch.id) + '?fields=author,authorThumbnails,subCount', function (err, d, base) {
      if (err || !d || r.dead) { return; }
      r.ch.name = d.author || r.ch.name;
      r.ch.av = proxiedAvatar(d.authorThumbnails, base) || r.ch.av;
      if (typeof d.subCount === 'number') { r.ch.sub = d.subCount; }
      var fi = followIndex(r.ch.id);
      if (fi >= 0) { follows[fi].name = r.ch.name; if (r.ch.av) { follows[fi].av = r.ch.av; } saveFollows(); }
      if (r === R) { renderTitle(); renderBar(); }
    });
  }

  function goBack() {
    if (navStack.length) {
      R.dead = true;
      R = navStack.pop();
      renderAll();
      go('results');
    } else {
      go('search');
    }
  }

  function searchPath(r, page) {
    var type = TYPES[r.f[0]][0];
    var p = '/api/v1/search?type=' + type + '&q=' + encodeURIComponent(r.query) + '&page=' + page;
    if (type !== 'channel') {
      if (SORTS[r.f[1]][0]) { p += '&sort_by=' + SORTS[r.f[1]][0]; }
      if (DATES[r.f[2]][0]) { p += '&date=' + DATES[r.f[2]][0]; }
      if (DURS[r.f[3]][0]) { p += '&duration=' + DURS[r.f[3]][0]; }
    }
    return p;
  }
  function channelPath(r, page) {
    var p = '/api/v1/channels/' + encodeURIComponent(r.ch.id) + '/videos?sort_by=' + CH_SORTS[r.cs][0];
    if (r.cont) { p += '&continuation=' + encodeURIComponent(r.cont); } else if (r.paged) { p += '&page=' + page; }
    return p;
  }

  function accept(r, v, base) {
    if (!v) { return null; }
    if (v.type === 'channel' && v.authorId) {
      v._av = proxiedAvatar(v.authorThumbnails, base); v._base = base;
      return 'c:' + v.authorId;
    }
    if (v.videoId && (v.type === 'video' || !v.type)) {
      v.type = 'video'; v._base = base;
      if (r.mode === 'channel') { v.authorId = v.authorId || r.ch.id; v.author = v.author || r.ch.name; }
      return v.videoId;
    }
    return null;
  }

  function loadMore() {
    var r = R;
    if (r.mode === 'follows' || r.loading || !r.more) { return; }
    r.loading = true;
    var page = r.page + 1;
    if (!r.items.length) { spin(true); }
    api(r.mode === 'channel' ? channelPath(r, page) : searchPath(r, page), function (err, data, base) {
      r.loading = false;
      spin(R.loading && !R.items.length);
      if (r.dead) { return; }
      var list = null, next = '';
      if (!err) {
        if (data instanceof Array) { list = data; if (r.mode === 'channel') { r.paged = true; } }
        else if (r.mode === 'channel' && data && data.videos instanceof Array) { list = data.videos; next = data.continuation || ''; }
      }
      if (!list) {
        r.more = false;
        if (!r.items.length) { setStatus(r, 'Couldn’t reach an Invidious instance. Press BACK, then open “Instance” to pick another.'); }
        return;
      }
      r.page = page; r.cont = next;
      var added = 0, i;
      for (i = 0; i < list.length; i++) {
        var key = accept(r, list[i], base);
        if (!key || r.seen[key]) { continue; }
        r.seen[key] = 1;
        r.items.push(list[i]);
        if (r === R) { appendCard(list[i], r.items.length - 1); }
        added++;
      }
      if (r.mode === 'channel' && !r.paged) { r.more = !!next; } else if (!added) { r.more = false; }
      if (!r.items.length) { setStatus(r, r.mode === 'channel' ? 'This channel has no videos.' : 'No results.'); }
      if (r === R) {
        if (page === 1) { renderTitle(); focusCard(0); } else { renderTitle(); }
      }
    });
  }

  function appendCard(v, i) {
    var isCh = v.type === 'channel';
    var c = el('div', 'card' + (isCh ? ' chan' : '')), th = el('div', 'thumb'), meta = [], d;
    if (isCh) {
      var nm = v.author || '?', av = el('div', 'avatar');
      if (v._av) { av.style.backgroundImage = 'url(' + (v._base || instance) + v._av + ')'; } else { av.textContent = nm.charAt(0).toUpperCase(); }
      th.appendChild(av);
      if (R.mode !== 'follows' && followIndex(v.authorId) >= 0) { th.appendChild(el('div', 'fav', '★ Following')); }
      c.appendChild(th);
      c.appendChild(el('div', 'ct', nm));
      if (typeof v.subCount === 'number') { meta.push(fmtNum(v.subCount) + ' subscribers'); }
      if (v.videoCount) { meta.push(fmtNum(v.videoCount) + ' videos'); }
      if (!meta.length) { meta.push('Channel'); }
    } else {
      th.style.backgroundImage = 'url(' + v._base + '/vi/' + v.videoId + '/mqdefault.jpg)';
      if (v.liveNow) { d = el('div', 'dur live', 'LIVE'); } else if (v.lengthSeconds) { d = el('div', 'dur', fmtTime(v.lengthSeconds)); }
      if (d) { th.appendChild(d); }
      c.appendChild(th);
      c.appendChild(el('div', 'ct', v.title || ''));
      meta.push(v.author || '');
      var vc = fmtCount(v.viewCount);
      if (vc) { meta.push(vc); }
      if (v.publishedText) { meta.push(v.publishedText); }
    }
    c.appendChild(el('div', 'cm', meta.join(' · ')));
    c.setAttribute('data-i', i);
    $('grid').appendChild(c);
  }

  function cards() { return $('grid').children; }

  function calcCols() {
    var cs = cards();
    if (!cs.length) { return 4; }
    var top = cs[0].offsetTop, n = 0;
    while (n < cs.length && cs[n].offsetTop === top) { n++; }
    return n || 1;
  }

  function focusCard(i) {
    var cs = cards();
    if (!cs.length) { return; }
    i = clamp(i, 0, cs.length - 1);
    if (cs[R.idx]) { setF(cs[R.idx], false); }
    R.idx = i;
    R.cols = calcCols();
    var c = cs[i];
    setF(c, R.zone === 'grid');
    var wrapH = $('grid-wrap').clientHeight, top = c.offsetTop, bottom = top + c.offsetHeight;
    if (top - R.ty < 0 || bottom - R.ty > wrapH - 10) {
      R.ty = Math.max(0, top - Math.round(wrapH * 0.08));
      if (i < R.cols) { R.ty = 0; }
    }
    var tr = 'translateY(' + (-R.ty) + 'px)';
    $('grid').style.webkitTransform = tr;
    $('grid').style.transform = tr;
    if (i >= cs.length - R.cols * 2) { loadMore(); }
  }

  function setZone(z) { R.zone = z; applyFocus(); }

  function activate(it) {
    if (!it) { return; }
    if (it.type === 'channel') { openChannel({ id: it.authorId, name: it.author, av: it._av }); } else { play(it); }
  }

  /* RED: follow / unfollow the focused channel (or the channel behind the focused video) */
  function redOnCard() {
    var it = R.items[R.idx];
    if (!it || !it.authorId) { return; }
    toggleFollow({ id: it.authorId, name: it.author, av: it.type === 'channel' ? it._av : '' });
    if (R.mode === 'follows') {
      R.items.splice(R.idx, 1);
      if (!R.items.length) { R.zone = 'bar'; R.status = 'You aren’t following any channels yet.'; R.idx = 0; }
      R.idx = clamp(R.idx, 0, Math.max(0, R.items.length - 1));
      renderAll();
      if (R.items.length) { focusCard(R.idx); }
    } else {
      renderAll();
      focusCard(R.idx);
    }
  }

  function barAction(id) {
    var fi = ['f-type', 'f-sort', 'f-date', 'f-dur'].indexOf(id);
    if (fi >= 0) {
      R.f[fi] = (R.f[fi] + 1) % FILTERS[fi].length;
      doSearch(R.query, true);
      return true;
    }
    if (id === 'newsearch') { if (R.mode === 'search') { go('search'); } else { goBack(); } return true; }
    if (id === 'f-follow') { toggleFollow({ id: R.ch.id, name: R.ch.name, av: R.ch.av }); renderBar(); return true; }
    if (id === 'f-csort') {
      var ch = R.ch, cs = (R.cs + 1) % CH_SORTS.length, bar = R.bar;
      R.dead = true;
      R = newR('channel'); R.ch = ch; R.cs = cs; R.bar = bar; R.zone = 'bar';
      renderAll();
      loadMore();
      return true;
    }
    return false;
  }

  screens.results = {
    el: $('s-results'),
    show: function () {
      renderBar();
      if (R.items.length) { focusCard(R.idx); }
    }
  };
  screens.results.key = function (k) {
    var ids = barIds();
    if (R.zone === 'bar') {
      if (k === 'down' && R.items.length) { setZone('grid'); return true; }
      if (k === 'left') { R.bar = clamp(R.bar - 1, 0, ids.length - 1); applyFocus(); return true; }
      if (k === 'right') { R.bar = clamp(R.bar + 1, 0, ids.length - 1); applyFocus(); return true; }
      if (k === 'enter') { return barAction(ids[R.bar]); }
      if (k === 'back') { goBack(); return true; }
      return k === 'up' || k === 'down';
    }
    var n = R.items.length;
    if (k === 'left') { if (R.idx % R.cols > 0) { focusCard(R.idx - 1); } return true; }
    if (k === 'right') { if (R.idx % R.cols < R.cols - 1 && R.idx + 1 < n) { focusCard(R.idx + 1); } return true; }
    if (k === 'up') { if (R.idx - R.cols >= 0) { focusCard(R.idx - R.cols); } else { setZone('bar'); } return true; }
    if (k === 'down') {
      if (R.idx + R.cols < n) { focusCard(R.idx + R.cols); } else if (R.idx + 1 < n) { focusCard(n - 1); } else { loadMore(); }
      return true;
    }
    if (k === 'pgup') { focusCard(R.idx - R.cols * 3); return true; }
    if (k === 'pgdn') { focusCard(Math.min(R.idx + R.cols * 3, n - 1)); return true; }
    if (k === 'enter' || k === 'play' || k === 'playpause') { activate(R.items[R.idx]); return true; }
    if (k === 'red') { redOnCard(); return true; }
    if (k === 'back') { goBack(); return true; }
    return false;
  };

  /* ============================================================ PLAYER */
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  var AV = (window.webapis && window.webapis.avplay) || null; /* Samsung AVPlay – only exists on the TV */
  var P = {
    vid: $('vid'), item: null, base: '', formats: [], fi: 0, speedI: 2, captions: [], capI: -1, cues: [],
    pending: 0, seekTimer: null, streak: 0, lastSeek: 0, osdTimer: null, tick: null,
    menuOpen: false, menuRow: 0, failovers: 0, resumeAt: 0, gen: 0, endTimer: null,
    sb: [], sbDone: {}, sbReq: null, marksDone: false,
    sbOn: store.get('sb') !== '0', hd: store.get('hd') === '1'
  };
  var E = { mode: 'html', t: 0, paused: true }; /* playback engine state: HTML5 <video> or AVPlay */

  function play(item) { go('player', item); }
  function noop() {}

  /* ---- engine abstraction: everything below talks to these, never to <video> directly ---- */
  function eTime() { return E.mode === 'av' ? E.t / 1000 : P.vid.currentTime; }
  function eDur() {
    if (E.mode === 'av') { try { return AV.getDuration() / 1000; } catch (e) { return 0; } }
    return P.vid.duration;
  }
  function ePaused() { return E.mode === 'av' ? E.paused : P.vid.paused; }
  function eBuf() {
    if (E.mode === 'av') { return 0; }
    var b = P.vid.buffered;
    return b && b.length ? b.end(b.length - 1) : 0;
  }
  function setIcon() { $('p-icon').textContent = ePaused() ? '❚❚' : '▶'; }
  function ePlay() {
    if (E.mode === 'av') { try { AV.play(); E.paused = false; } catch (e) { /* ignore */ } setIcon(); return; }
    var p = P.vid.play();
    if (p && p.catch) { p.catch(noop); }
  }
  function ePause() {
    if (E.mode === 'av') { try { AV.pause(); E.paused = true; } catch (e) { /* ignore */ } setIcon(); return; }
    P.vid.pause();
  }
  function eSeek(t) {
    if (E.mode === 'av') {
      E.t = t * 1000;
      try { AV.seekTo(Math.round(t * 1000), noop, noop); } catch (e) { /* ignore */ }
      return;
    }
    try { P.vid.currentTime = t; } catch (e2) { /* ignore */ }
  }
  function eStop() {
    if (E.mode === 'av') {
      try { AV.stop(); } catch (e) { /* ignore */ }
      try { AV.close(); } catch (e2) { /* ignore */ }
    }
    var v = P.vid;
    try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e3) { /* ignore */ }
    document.documentElement.classList.remove('av');
    v.style.display = '';
    E.mode = 'html'; E.t = 0; E.paused = true;
  }
  function endPlayback() {
    clearTimeout(P.endTimer);
    P.endTimer = setTimeout(function () { if (curName === 'player') { go('results'); } }, 800);
  }

  screens.player = {
    el: $('s-player'),
    show: function (item) {
      P.chan = { id: item.authorId || '', name: item.author || '', av: '' };
      P.item = item; P.gen++; P.failovers = 0; P.speedI = 2; P.capI = -1; P.cues = []; P.captions = [];
      P.pending = 0; P.menuOpen = false; P.resumeAt = 0;
      P.sb = []; P.sbDone = {}; P.sbReq = null; P.marksDone = false;
      $('menu').className = ''; $('subs').textContent = ''; $('p-msg').textContent = ''; $('p-marks').innerHTML = '';
      $('p-title').textContent = item.title || '';
      $('p-author').textContent = item.author || '';
      $('p-icon').textContent = '▶';
      $('p-fill').style.width = '0'; $('p-buf').style.width = '0';
      $('p-time').textContent = '0:00'; $('p-dur').textContent = item.liveNow ? 'LIVE' : fmtTime(item.lengthSeconds);
      spin(true);
      showOsd();
      clearInterval(P.tick);
      P.tick = setInterval(tick, 250);
      loadInfo(item.videoId, P.gen);
    },
    hide: function () {
      P.gen++;
      clearInterval(P.tick); clearTimeout(P.osdTimer); clearTimeout(P.seekTimer); clearTimeout(P.endTimer);
      eStop();
      spin(false);
      $('osd').className = ''; $('menu').className = '';
    }
  };

  function tick() {
    updateBar();
    renderSub();
    sbCheck();
  }

  function loadInfo(id, gen) {
    var fields = 'title,author,authorId,authorThumbnails,lengthSeconds,liveNow,hlsUrl,formatStreams,captions';
    api('/api/v1/videos/' + encodeURIComponent(id) + '?local=true&fields=' + fields, function (err, d, base) {
      if (gen !== P.gen) { return; }
      if (err || !d) { return fail('Couldn’t load this video. Press BACK.'); }
      P.base = base;
      if (d.authorId) { P.chan = { id: d.authorId, name: d.author || P.chan.name, av: proxiedAvatar(d.authorThumbnails, base) || P.chan.av }; }
      var fm = [], i, s;
      if (d.liveNow && d.hlsUrl) {
        fm.push({ label: 'Live', url: /^https?:/.test(d.hlsUrl) ? d.hlsUrl : base + d.hlsUrl });
      } else {
        var streams = d.formatStreams || [], mp4 = [];
        for (i = 0; i < streams.length; i++) {
          s = streams[i];
          if (!s.itag) { continue; }
          if ((s.container || '') === 'mp4' || /mp4/.test(s.type || '')) { mp4.push(s); }
        }
        if (!mp4.length) { mp4 = streams; }
        for (i = 0; i < mp4.length; i++) {
          s = mp4[i];
          fm.push({
            label: s.qualityLabel || s.quality || ('itag ' + s.itag),
            h: parseInt(s.qualityLabel || s.resolution || '0', 10) || 0,
            url: base + '/latest_version?id=' + encodeURIComponent(id) + '&itag=' + s.itag + '&local=true'
          });
        }
        fm.sort(function (a, b) { return b.h - a.h; });
        if (AV) { /* adaptive (HD) playback through the TV's native player */
          fm.unshift({ label: 'HD adaptive (beta)', dash: true, url: base + '/api/manifest/dash/id/' + encodeURIComponent(id) + '?local=true' });
        }
      }
      if (!fm.length) { return fail('No playable stream on this instance. Press BACK.'); }
      P.formats = fm;
      P.fi = (fm[0].dash && !P.hd && fm.length > 1) ? 1 : 0;
      P.captions = d.captions || [];
      if (d.title) { $('p-title').textContent = d.title; }
      if (d.author) { $('p-author').textContent = d.author; }
      startStream(0);
      if (P.sbOn && !d.liveNow) { loadSB(id, gen); }
      var pref = store.get('sublang'), ci;
      if (pref) {
        for (ci = 0; ci < P.captions.length; ci++) { if (capCode(P.captions[ci]) === pref) { setCaption(ci); break; } }
      }
    });
  }
  function capCode(c) { return c.language_code || c.languageCode || c.label || ''; }

  function fail(msg) {
    spin(false);
    $('p-msg').textContent = msg;
    showOsd(true);
  }

  function startStream(resumeAt) {
    var f = P.formats[P.fi], v = P.vid;
    P.resumeAt = resumeAt || 0;
    $('p-msg').textContent = '';
    spin(true);
    eStop();
    if (f.dash && AV) {
      E.mode = 'av'; E.t = P.resumeAt * 1000; E.paused = true;
      document.documentElement.classList.add('av');
      v.style.display = 'none';
      return avStart(f.url);
    }
    v.src = f.url;
    try { v.load(); } catch (e) { /* ignore */ }
    ePlay();
  }

  function avStart(url) {
    var gen = P.gen;
    function bad() { if (gen === P.gen) { onVideoError(); } }
    try {
      AV.open(url);
      AV.setDisplayRect(0, 0, window.innerWidth || 1920, window.innerHeight || 1080);
      AV.setListener({
        onbufferingstart: function () { spin(true); },
        onbufferingprogress: noop,
        onbufferingcomplete: function () { spin(false); },
        oncurrentplaytime: function (ms) { E.t = ms; },
        onevent: noop, onsubtitlechange: noop, ondrmevent: noop,
        onstreamcompleted: function () { if (gen === P.gen) { endPlayback(); } },
        onerror: bad
      });
      AV.prepareAsync(function () {
        if (gen !== P.gen) { return; }
        spin(false);
        if (P.resumeAt > 0) { eSeek(P.resumeAt); P.resumeAt = 0; }
        ePlay();
        showOsd();
      }, bad);
    } catch (e) { bad(); }
  }

  function onVideoError() {
    if (!P.item || curName !== 'player' || !P.formats.length) { return; }
    var t = eTime() || P.resumeAt;
    if (P.fi + 1 < P.formats.length) {
      P.fi++;
      toast('Trying ' + P.formats[P.fi].label + '…');
      return startStream(t);
    }
    /* every stream on this instance failed – try the next instance once or twice */
    if (P.failovers < 2) {
      P.failovers++;
      var list = instanceList(), i, next = '';
      for (i = 0; i < list.length; i++) { if (list[i] !== P.base) { next = list[i]; break; } }
      if (next) {
        toast('Playback failed, trying ' + hostOf(next) + '…');
        setInstance(next);
        P.gen++;
        return loadInfo(P.item.videoId, P.gen);
      }
    }
    fail('This video can’t be played. Press BACK.');
  }

  (function wireVideo() {
    var v = P.vid;
    v.addEventListener('error', function () { if (E.mode === 'html') { onVideoError(); } }, false);
    v.addEventListener('loadedmetadata', function () {
      if (P.resumeAt > 0 && isFinite(v.duration)) { eSeek(P.resumeAt); }
      P.resumeAt = 0;
      v.playbackRate = SPEEDS[P.speedI];
    }, false);
    v.addEventListener('playing', function () { spin(false); setIcon(); scheduleOsdHide(); }, false);
    v.addEventListener('waiting', function () { spin(true); }, false);
    v.addEventListener('pause', function () { setIcon(); showOsd(); }, false);
    v.addEventListener('ended', endPlayback, false);
    document.addEventListener('visibilitychange', function () { if (document.hidden && curName === 'player') { ePause(); } }, false);
  })();

  function updateBar() {
    var d = eDur(), live = !isFinite(d) || !d;
    var pos = clamp(eTime() + P.pending, 0, live ? 1e9 : d);
    $('p-time').textContent = fmtTime(pos);
    if (!live) {
      $('p-dur').textContent = fmtTime(d);
      $('p-fill').style.width = (pos / d * 100) + '%';
      $('p-buf').style.width = Math.min(100, eBuf() / d * 100) + '%';
      if (!P.marksDone && P.sb.length) { renderMarks(d); }
    } else {
      $('p-fill').style.width = '0';
    }
  }

  function showOsd(keep) {
    $('osd').className = 'on';
    setIcon();
    updateBar();
    clearTimeout(P.osdTimer);
    if (!keep) { scheduleOsdHide(); }
  }
  function scheduleOsdHide() {
    clearTimeout(P.osdTimer);
    P.osdTimer = setTimeout(function () {
      if (!ePaused() && !P.menuOpen && !P.pending) { $('osd').className = ''; } else { scheduleOsdHide(); }
    }, 4000);
  }

  function togglePlay() {
    if (ePaused()) { ePlay(); } else { ePause(); }
    showOsd();
  }
  function seekBy(dir) {
    var now = new Date().getTime();
    P.streak = (now - P.lastSeek < 900) ? P.streak + 1 : 0;
    P.lastSeek = now;
    var step = P.streak < 3 ? 10 : (P.streak < 8 ? 30 : 60);
    P.pending += dir * step;
    showOsd(true);
    clearTimeout(P.seekTimer);
    P.seekTimer = setTimeout(function () {
      var d = eDur();
      if (isFinite(d) && d > 0) { eSeek(clamp(eTime() + P.pending, 0, d)); }
      P.pending = 0;
      showOsd();
    }, 550);
  }

  /* ---- SponsorBlock ----
     Privacy: we send only the first 4 hex chars of sha256(videoId), as the SponsorBlock API's
     k-anonymity endpoint intends, and pick our video out of the response locally. */
  function loadSB(id, gen) {
    if (P.sbReq === id) { return; }
    P.sbReq = id; P.sb = []; P.sbDone = {}; P.marksDone = false;
    var url = SB_API + '/api/skipSegments/' + sha256hex(id).substr(0, 4) +
      '?categories=' + encodeURIComponent(JSON.stringify(SB_CATS)) + '&actionTypes=' + encodeURIComponent('["skip"]');
    getJSON(url, 8000, function (err, data) {
      if (gen !== P.gen) { P.sbReq = null; return; }
      if (err || !(data instanceof Array)) { return; }
      var out = [], i, j;
      for (i = 0; i < data.length; i++) {
        if (!data[i] || data[i].videoID !== id) { continue; }
        var segs = data[i].segments || [];
        for (j = 0; j < segs.length; j++) {
          var s = segs[j];
          if (s.segment && s.segment.length === 2 && (!s.actionType || s.actionType === 'skip')) {
            out.push({ a: s.segment[0], b: s.segment[1], cat: s.category, id: s.UUID || (s.category + j) });
          }
        }
      }
      out.sort(function (x, y) { return x.a - y.a; });
      P.sb = out; P.marksDone = false;
    });
  }
  function sbCheck() {
    if (!P.sbOn || !P.sb.length || ePaused()) { return; }
    var d = eDur();
    if (!isFinite(d) || !d) { return; }
    var t = eTime(), i;
    for (i = 0; i < P.sb.length; i++) {
      var s = P.sb[i];
      if (!P.sbDone[s.id] && t >= s.a && t < s.b - 0.3) {
        P.sbDone[s.id] = 1; /* skip each segment once, so rewinding into it works */
        toast('Skipped ' + (SB_NAMES[s.cat] || 'segment'), 2200);
        eSeek(s.b >= d - 1 ? Math.max(0, d - 0.3) : s.b);
        return;
      }
    }
  }
  function renderMarks(d) {
    var m = $('p-marks'), i;
    m.innerHTML = '';
    for (i = 0; i < P.sb.length; i++) {
      var s = P.sb[i], mk = document.createElement('i');
      mk.style.left = clamp(s.a / d * 100, 0, 100) + '%';
      mk.style.width = Math.max(0.3, (clamp(s.b, 0, d) - s.a) / d * 100) + '%';
      mk.style.background = SB_COLORS[s.cat] || '#0f0';
      m.appendChild(mk);
    }
    P.marksDone = true;
  }

  /* ---- subtitles (parsed from the instance's WebVTT) ---- */
  function vttSeconds(s) {
    var p = s.replace(',', '.').split(':'), n = 0, i;
    for (i = 0; i < p.length; i++) { n = n * 60 + parseFloat(p[i]); }
    return n;
  }
  function parseVTT(text) {
    var blocks = text.replace(/\r/g, '').split(/\n\n+/), cues = [], i, j;
    for (i = 0; i < blocks.length; i++) {
      var lines = blocks[i].split('\n');
      for (j = 0; j < lines.length; j++) {
        var m = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)/.exec(lines[j]);
        if (m) {
          var body = lines.slice(j + 1).join('\n').replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
          cues.push({ a: vttSeconds(m[1]), b: vttSeconds(m[2]), t: body });
          break;
        }
      }
    }
    return cues;
  }
  function setCaption(i) {
    P.capI = i; P.cues = []; $('subs').textContent = '';
    if (i < 0) { return; }
    var gen = P.gen, c = P.captions[i], x = new XMLHttpRequest();
    var url = /^https?:/.test(c.url) ? c.url : P.base + c.url;
    x.onreadystatechange = function () {
      if (x.readyState !== 4 || gen !== P.gen) { return; }
      if (x.status === 200) { P.cues = parseVTT(x.responseText); } else { toast('Subtitles unavailable'); P.capI = -1; }
    };
    try { x.open('GET', url, true); x.send(); } catch (e) { P.capI = -1; }
  }
  function renderSub() {
    if (!P.cues.length) { return; }
    var t = eTime(), txt = '', i;
    for (i = 0; i < P.cues.length; i++) { if (t >= P.cues[i].a && t <= P.cues[i].b) { txt = P.cues[i].t; break; } }
    if ($('subs').textContent !== txt) { $('subs').textContent = txt; }
  }

  /* ---- options menu: quality / speed / subtitles / SponsorBlock ---- */
  function menuRows() {
    return [
      { name: 'Quality', val: function () { return P.formats[P.fi] ? P.formats[P.fi].label : '-'; },
        change: function (d) {
          var n = clamp(P.fi + d, 0, P.formats.length - 1);
          if (n !== P.fi) {
            P.fi = n;
            if (AV) { P.hd = !!P.formats[n].dash; store.set('hd', P.hd ? '1' : '0'); }
            startStream(eTime());
          }
        } },
      { name: 'Speed', val: function () { return E.mode === 'av' ? 'n/a (HD)' : SPEEDS[P.speedI] + '×'; },
        change: function (d) {
          if (E.mode === 'av') { return; }
          P.speedI = clamp(P.speedI + d, 0, SPEEDS.length - 1); P.vid.playbackRate = SPEEDS[P.speedI];
        } },
      { name: 'Subtitles', val: function () { return P.capI < 0 ? 'Off' : (P.captions[P.capI].label || capCode(P.captions[P.capI]) || 'On'); },
        change: function (d) {
          var n = clamp(P.capI + d, -1, P.captions.length - 1);
          if (n !== P.capI) { setCaption(n); store.set('sublang', n < 0 ? '' : capCode(P.captions[n])); }
        } },
      { name: 'SponsorBlock', val: function () { return P.sbOn ? 'On' : 'Off'; },
        change: function () {
          P.sbOn = !P.sbOn; store.set('sb', P.sbOn ? '1' : '0');
          if (P.sbOn && P.item) { loadSB(P.item.videoId, P.gen); }
        } },
      { name: 'Follow channel', val: function () { return followIndex(P.chan.id) >= 0 ? 'Yes' : 'No'; },
        change: function () {
          if (!P.chan.id) { toast('Channel unknown'); return; }
          toggleFollow(P.chan);
        } },
      { name: 'Channel', val: function () { return P.chan.name || 'Open'; },
        act: function () {
          if (!P.chan.id) { toast('Channel unknown'); return; }
          P.menuOpen = false;
          openChannel(P.chan);
        }, change: noop }
    ];
  }
  function renderMenu() {
    var m = $('menu'), rows = menuRows(), i;
    m.innerHTML = '';
    for (i = 0; i < rows.length; i++) {
      var r = el('div', 'mrow' + (i === P.menuRow ? ' f' : ''));
      r.appendChild(el('span', '', rows[i].name));
      r.appendChild(el('b', '', rows[i].act ? rows[i].val() + '  ›' : '‹  ' + rows[i].val() + '  ›'));
      m.appendChild(r);
    }
    m.className = 'on';
  }
  function closeMenu() { P.menuOpen = false; $('menu').className = ''; showOsd(); }

  screens.player.key = function (k) {
    if (P.menuOpen) {
      if (k === 'up') { P.menuRow = clamp(P.menuRow - 1, 0, menuRows().length - 1); }
      else if (k === 'down') { P.menuRow = clamp(P.menuRow + 1, 0, menuRows().length - 1); }
      else if (k === 'left') { menuRows()[P.menuRow].change(-1); }
      else if (k === 'right') { menuRows()[P.menuRow].change(1); }
      else if (k === 'enter' && menuRows()[P.menuRow].act) { menuRows()[P.menuRow].act(); return true; }
      else if (k === 'enter' || k === 'back') { closeMenu(); return true; }
      else { return false; }
      renderMenu(); showOsd(true);
      return true;
    }
    if (/^n\d$/.test(k)) { /* number keys jump to 0-90% of the video */
      var dd = eDur();
      if (isFinite(dd) && dd > 0) { eSeek(dd * parseInt(k.charAt(1), 10) / 10); showOsd(); }
      return true;
    }
    switch (k) {
      case 'enter': case 'playpause': togglePlay(); return true;
      case 'play': if (ePaused()) { togglePlay(); } return true;
      case 'pause': if (!ePaused()) { togglePlay(); } return true;
      case 'left': case 'rw': seekBy(-1); return true;
      case 'right': case 'ff': seekBy(1); return true;
      case 'up': case 'down': P.menuOpen = true; P.menuRow = 0; renderMenu(); showOsd(true); return true;
      case 'back': case 'stop': go('results'); return true;
    }
    return false;
  };

  /* ============================================================ SETTINGS */
  var T = { idx: 0, rows: [], pings: {}, ty: 0, gen: 0 };

  screens.settings = {
    el: $('s-settings'),
    show: function () {
      T.gen++;
      T.rows = instanceList().slice(0, 14);
      T.idx = 0; T.ty = 0; T.pings = {};
      $('custom').value = '';
      renderSettings();
      pingAll(T.gen);
      getJSON(INSTANCE_LIST_URL, 8000, function (err, data) {
        if (err || curName !== 'settings' || !(data instanceof Array)) { return; }
        var out = [], i;
        for (i = 0; i < data.length; i++) {
          var d = data[i] && data[i][1];
          if (d && d.type === 'https' && d.api === true && d.uri) { out.push(normBase(d.uri)); }
        }
        if (!out.length) { return; }
        fetchedInstances = out;
        var sel = T.rows[T.idx];
        T.rows = instanceList().slice(0, 14);
        T.idx = Math.max(0, T.rows.indexOf(sel));
        renderSettings();
        pingAll(T.gen);
      });
    },
    hide: function () { $('custom').blur(); }
  };

  function pingAll(gen) {
    var i;
    for (i = 0; i < T.rows.length; i++) {
      (function (base) {
        if (T.pings[base] !== undefined) { return; }
        var t0 = new Date().getTime();
        T.pings[base] = '…';
        getJSON(base + '/api/v1/stats', 7000, function (err) {
          if (gen !== T.gen) { return; }
          T.pings[base] = err ? 'unreachable' : (new Date().getTime() - t0) + ' ms';
          renderSettings();
        });
      })(T.rows[i]);
    }
  }

  function renderSettings() {
    var host = $('inst-list'), inner = $('inst-list-in'), i;
    if (!inner) { inner = el('div'); inner.id = 'inst-list-in'; host.appendChild(inner); }
    inner.innerHTML = '';
    for (i = 0; i < T.rows.length; i++) {
      var b = T.rows[i], r = el('div', 'irow' + (i === T.idx ? ' f' : ''));
      r.appendChild(el('span', 'cur', b === instance ? '●' : ' '));
      r.appendChild(el('span', 'nm', hostOf(b) + (customInstances.indexOf(b) >= 0 ? '  (custom)' : '')));
      var p = T.pings[b], st = el('span', 'st' + (p && p.indexOf('ms') > 0 ? ' ok' : (p === 'unreachable' ? ' bad' : '')), p || '');
      r.appendChild(st);
      inner.appendChild(r);
    }
    setF($('custom-row'), T.idx === T.rows.length);
    var rowH = 3.6 * parseFloat(document.documentElement.style.fontSize || '20');
    var vis = $('inst-list').clientHeight;
    var top = T.idx * rowH;
    if (top - T.ty < 0) { T.ty = top; } else if (top + rowH - T.ty > vis) { T.ty = top + rowH - vis; }
    var tr = 'translateY(' + (-T.ty) + 'px)';
    inner.style.webkitTransform = tr; inner.style.transform = tr;
  }

  function addCustom() {
    var u = normBase($('custom').value);
    if (!u || !/^https?:\/\/[^\s\/]+\.[^\s\/]+/.test(u)) { toast('That doesn’t look like a valid address'); return; }
    if (customInstances.indexOf(u) < 0) { customInstances.push(u); store.set('custom', JSON.stringify(customInstances)); }
    setInstance(u);
    toast('Using ' + hostOf(u));
    go('search');
  }

  screens.settings.key = function (k) {
    var n = T.rows.length;
    if (k === 'up') { T.idx = clamp(T.idx - 1, 0, n); if (T.idx < n) { $('custom').blur(); } }
    else if (k === 'down') { T.idx = clamp(T.idx + 1, 0, n); if (T.idx === n) { $('custom').focus(); } }
    else if (k === 'enter') {
      if (T.idx < n) { setInstance(T.rows[T.idx]); go('search'); return true; }
      if (HAS_TIZEN) { return false; }
      addCustom(); return true;
    }
    else if (k === 'done') { addCustom(); return true; }
    else if (k === 'cancel') { $('custom').blur(); return true; }
    else if (k === 'red') {
      var b = T.rows[T.idx], ci = customInstances.indexOf(b);
      if (b && ci >= 0) {
        customInstances.splice(ci, 1);
        store.set('custom', JSON.stringify(customInstances));
        if (b === instance) { setInstance(DEFAULT_INSTANCES[0]); }
        T.rows = instanceList().slice(0, 14);
        T.idx = clamp(T.idx, 0, T.rows.length);
      }
    }
    else if (k === 'back') { go('search'); return true; }
    else if (k === 'left' || k === 'right') { return true; }
    else { return false; }
    renderSettings();
    return true;
  };

  /* ============================================================ KEYS */
  function keyName(e) {
    switch (e.keyCode) {
      case 37: return 'left';
      case 38: return 'up';
      case 39: return 'right';
      case 40: return 'down';
      case 13: return 'enter';
      case 10009: case 27: return 'back';
      case 8: return 'backspace';
      case 415: return 'play';
      case 19: return 'pause';
      case 10252: case 32: return 'playpause';
      case 413: return 'stop';
      case 417: return 'ff';
      case 412: return 'rw';
      case 65376: return 'done';
      case 65385: return 'cancel';
      case 403: return 'red';
      case 427: return 'pgup';
      case 428: return 'pgdn';
    }
    if (e.keyCode >= 48 && e.keyCode <= 57) { return 'n' + (e.keyCode - 48); }
    if (e.keyCode >= 96 && e.keyCode <= 105) { return 'n' + (e.keyCode - 96); }
    return '';
  }

  document.addEventListener('keydown', function (e) {
    var k = keyName(e);
    if (!k) { return; }
    var a = document.activeElement, typing = a && a.tagName === 'INPUT';
    if (k === 'backspace') { if (typing) { return; } k = 'back'; }
    if (k === 'playpause' && e.keyCode === 32 && typing) { return; }
    if (typing && /^n\d$/.test(k)) { return; }
    if (cur && cur.key && cur.key(k, e)) { e.preventDefault(); }
  }, false);

  /* ============================================================ BOOT */
  function fitRoot() {
    var w = window.innerWidth || 1920;
    document.documentElement.style.fontSize = (w / 96) + 'px';
  }
  window.addEventListener('resize', function () { fitRoot(); if (curName === 'results') { focusCard(R.idx); } }, false);
  fitRoot();

  if (HAS_TIZEN) {
    try {
      var tvKeys = ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaFastForward', 'MediaRewind', 'ColorF0Red', 'ChannelUp', 'ChannelDown', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
      for (var ki = 0; ki < tvKeys.length; ki++) { try { window.tizen.tvinputdevice.registerKey(tvKeys[ki]); } catch (e1) { /* ignore */ } }
    } catch (e2) { /* ignore */ }
  }

  $('go').addEventListener('click', function () { doSearch($('q').value); }, false);
  $('fol').addEventListener('click', function () { openFollows(); }, false);
  $('cfg').addEventListener('click', function () { go('settings'); }, false);
  go('search');
})();
