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
      S.items = [$('q'), $('go'), $('cfg')];
      updateInstLabel();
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
      if (S.idx === 1) { doSearch($('q').value); } else { go('settings'); }
      return true;
    }
    if (k === 'back') { exitApp(); return true; }
    return false;
  };

  /* ============================================================ RESULTS */
  var R = { query: '', page: 0, items: [], seen: {}, loading: false, more: true, idx: 0, zone: 'grid', cols: 4, ty: 0, gen: 0 };

  function doSearch(q) {
    q = (q || '').replace(/^\s+|\s+$/g, '');
    if (!q) { toast('Type something to search'); return; }
    R.query = q; R.page = 0; R.items = []; R.seen = {}; R.more = true; R.idx = 0; R.zone = 'grid'; R.ty = 0; R.gen++;
    $('grid').innerHTML = '';
    $('r-status').textContent = '';
    $('r-title').textContent = '“' + q + '”';
    go('results');
    loadMore();
  }

  function loadMore() {
    if (R.loading || !R.more) { return; }
    R.loading = true;
    var gen = R.gen, page = R.page + 1;
    if (page === 1) { spin(true); }
    api('/api/v1/search?type=video&q=' + encodeURIComponent(R.query) + '&page=' + page, function (err, data, base) {
      if (gen !== R.gen) { return; }
      R.loading = false;
      spin(false);
      if (err || !(data instanceof Array)) {
        R.more = false;
        if (!R.items.length) {
          $('r-status').textContent = 'Couldn’t reach an Invidious instance. Press BACK, then open “Instance” to pick another.';
        }
        return;
      }
      R.page = page;
      var added = 0;
      for (var i = 0; i < data.length; i++) {
        var v = data[i];
        if (!v || v.type !== 'video' || !v.videoId || R.seen[v.videoId]) { continue; }
        R.seen[v.videoId] = 1;
        v._base = base;
        R.items.push(v);
        appendCard(v, R.items.length - 1);
        added++;
      }
      if (!added) { R.more = false; }
      if (!R.items.length) { $('r-status').textContent = 'No results.'; }
      if (page === 1) { focusCard(0); }
    });
  }

  function appendCard(v, i) {
    var c = el('div', 'card');
    var th = el('div', 'thumb');
    th.style.backgroundImage = 'url(' + v._base + '/vi/' + v.videoId + '/mqdefault.jpg)';
    var d;
    if (v.liveNow) { d = el('div', 'dur live', 'LIVE'); } else if (v.lengthSeconds) { d = el('div', 'dur', fmtTime(v.lengthSeconds)); }
    if (d) { th.appendChild(d); }
    c.appendChild(th);
    c.appendChild(el('div', 'ct', v.title || ''));
    var meta = [v.author || ''];
    var vc = fmtCount(v.viewCount);
    if (vc) { meta.push(vc); }
    if (v.publishedText) { meta.push(v.publishedText); }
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

  function setZone(z) {
    R.zone = z;
    setF($('newsearch'), z === 'bar');
    var cs = cards();
    if (cs[R.idx]) { setF(cs[R.idx], z === 'grid'); }
  }

  screens.results = {
    el: $('s-results'),
    show: function () {
      setZone(R.zone);
      if (R.items.length) { focusCard(R.idx); }
    }
  };
  screens.results.key = function (k) {
    if (R.zone === 'bar') {
      if (k === 'down' && R.items.length) { setZone('grid'); return true; }
      if (k === 'enter' || k === 'back') { go('search'); return true; }
      return k === 'left' || k === 'right' || k === 'up';
    }
    var n = R.items.length;
    if (k === 'left') { if (R.idx % R.cols > 0) { focusCard(R.idx - 1); } return true; }
    if (k === 'right') { if (R.idx % R.cols < R.cols - 1 && R.idx + 1 < n) { focusCard(R.idx + 1); } return true; }
    if (k === 'up') { if (R.idx - R.cols >= 0) { focusCard(R.idx - R.cols); } else { setZone('bar'); } return true; }
    if (k === 'down') {
      if (R.idx + R.cols < n) { focusCard(R.idx + R.cols); } else if (R.idx + 1 < n) { focusCard(n - 1); } else { loadMore(); }
      return true;
    }
    if (k === 'enter' || k === 'play' || k === 'playpause') { if (n) { play(R.items[R.idx]); } return true; }
    if (k === 'back') { go('search'); return true; }
    return false;
  };

  /* ============================================================ PLAYER */
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  var P = {
    vid: $('vid'), item: null, base: '', formats: [], fi: 0, speedI: 2, captions: [], capI: -1, cues: [],
    pending: 0, seekTimer: null, streak: 0, lastSeek: 0, osdTimer: null, tick: null,
    menuOpen: false, menuRow: 0, failovers: 0, resumeAt: 0, gen: 0, endTimer: null
  };

  function play(item) { go('player', item); }

  screens.player = {
    el: $('s-player'),
    show: function (item) {
      P.item = item; P.gen++; P.failovers = 0; P.speedI = 2; P.capI = -1; P.cues = []; P.captions = [];
      P.pending = 0; P.menuOpen = false; P.resumeAt = 0;
      $('menu').className = ''; $('subs').textContent = ''; $('p-msg').textContent = '';
      $('p-title').textContent = item.title || '';
      $('p-author').textContent = item.author || '';
      $('p-icon').textContent = '▶';
      $('p-fill').style.width = '0'; $('p-buf').style.width = '0';
      $('p-time').textContent = '0:00'; $('p-dur').textContent = item.liveNow ? 'LIVE' : fmtTime(item.lengthSeconds);
      spin(true);
      showOsd();
      clearInterval(P.tick);
      P.tick = setInterval(updateBar, 400);
      loadInfo(item.videoId, P.gen);
    },
    hide: function () {
      P.gen++;
      clearInterval(P.tick); clearTimeout(P.osdTimer); clearTimeout(P.seekTimer); clearTimeout(P.endTimer);
      var v = P.vid;
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ }
      spin(false);
      $('osd').className = ''; $('menu').className = '';
    }
  };

  function loadInfo(id, gen) {
    var fields = 'title,author,lengthSeconds,liveNow,hlsUrl,formatStreams,captions';
    api('/api/v1/videos/' + encodeURIComponent(id) + '?fields=' + fields, function (err, d, base) {
      if (gen !== P.gen) { return; }
      if (err || !d) { return fail('Couldn’t load this video. Press BACK.'); }
      P.base = base;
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
      }
      if (!fm.length) { return fail('No playable stream on this instance. Press BACK.'); }
      P.formats = fm; P.fi = 0;
      P.captions = d.captions || [];
      if (d.title) { $('p-title').textContent = d.title; }
      if (d.author) { $('p-author').textContent = d.author; }
      startStream(0);
    });
  }

  function fail(msg) {
    spin(false);
    $('p-msg').textContent = msg;
    showOsd(true);
  }

  function startStream(resumeAt) {
    var v = P.vid;
    P.resumeAt = resumeAt || 0;
    $('p-msg').textContent = '';
    spin(true);
    v.src = P.formats[P.fi].url;
    try { v.load(); } catch (e) { /* ignore */ }
    var p = v.play();
    if (p && p.catch) { p.catch(function () { /* surfaced through 'error' event */ }); }
  }

  function onVideoError() {
    if (!P.item || curName !== 'player' || !P.formats.length) { return; }
    var t = P.vid.currentTime || P.resumeAt;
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
    v.addEventListener('error', onVideoError, false);
    v.addEventListener('loadedmetadata', function () {
      if (P.resumeAt > 0 && isFinite(v.duration)) { try { v.currentTime = P.resumeAt; } catch (e) { /* ignore */ } }
      P.resumeAt = 0;
      v.playbackRate = SPEEDS[P.speedI];
    }, false);
    v.addEventListener('playing', function () { spin(false); $('p-icon').textContent = '▶'; scheduleOsdHide(); }, false);
    v.addEventListener('waiting', function () { spin(true); }, false);
    v.addEventListener('pause', function () { $('p-icon').textContent = '❚❚'; showOsd(); }, false);
    v.addEventListener('timeupdate', renderSub, false);
    v.addEventListener('ended', function () {
      P.endTimer = setTimeout(function () { if (curName === 'player') { go('results'); } }, 800);
    }, false);
    document.addEventListener('visibilitychange', function () { if (document.hidden && curName === 'player') { v.pause(); } }, false);
  })();

  function updateBar() {
    var v = P.vid, d = v.duration, live = !isFinite(d) || !d;
    var pos = clamp(v.currentTime + P.pending, 0, live ? 1e9 : d);
    $('p-time').textContent = fmtTime(pos);
    if (!live) {
      $('p-dur').textContent = fmtTime(d);
      $('p-fill').style.width = (pos / d * 100) + '%';
      var b = v.buffered;
      $('p-buf').style.width = (b && b.length ? Math.min(100, b.end(b.length - 1) / d * 100) : 0) + '%';
    } else {
      $('p-fill').style.width = '0';
    }
  }

  function showOsd(keep) {
    $('osd').className = 'on';
    updateBar();
    clearTimeout(P.osdTimer);
    if (!keep) { scheduleOsdHide(); }
  }
  function scheduleOsdHide() {
    clearTimeout(P.osdTimer);
    P.osdTimer = setTimeout(function () {
      if (!P.vid.paused && !P.menuOpen && !P.pending) { $('osd').className = ''; } else { scheduleOsdHide(); }
    }, 4000);
  }

  function togglePlay() {
    var v = P.vid;
    if (v.paused) { var p = v.play(); if (p && p.catch) { p.catch(function () {}); } } else { v.pause(); }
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
      var v = P.vid;
      if (isFinite(v.duration)) { try { v.currentTime = clamp(v.currentTime + P.pending, 0, v.duration); } catch (e) { /* ignore */ } }
      P.pending = 0;
      showOsd();
    }, 550);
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
    var t = P.vid.currentTime, txt = '', i;
    for (i = 0; i < P.cues.length; i++) { if (t >= P.cues[i].a && t <= P.cues[i].b) { txt = P.cues[i].t; break; } }
    if ($('subs').textContent !== txt) { $('subs').textContent = txt; }
  }

  /* ---- options menu: quality / speed / subtitles ---- */
  function menuRows() {
    return [
      { name: 'Quality', val: function () { return P.formats[P.fi] ? P.formats[P.fi].label : '-'; },
        change: function (d) {
          var n = clamp(P.fi + d, 0, P.formats.length - 1);
          if (n !== P.fi) { P.fi = n; startStream(P.vid.currentTime); }
        } },
      { name: 'Speed', val: function () { return SPEEDS[P.speedI] + '×'; },
        change: function (d) { P.speedI = clamp(P.speedI + d, 0, SPEEDS.length - 1); P.vid.playbackRate = SPEEDS[P.speedI]; } },
      { name: 'Subtitles', val: function () { return P.capI < 0 ? 'Off' : (P.captions[P.capI].label || P.captions[P.capI].language_code || 'On'); },
        change: function (d) {
          var n = clamp(P.capI + d, -1, P.captions.length - 1);
          if (n !== P.capI) { setCaption(n); }
        } }
    ];
  }
  function renderMenu() {
    var m = $('menu'), rows = menuRows(), i;
    m.innerHTML = '';
    for (i = 0; i < rows.length; i++) {
      var r = el('div', 'mrow' + (i === P.menuRow ? ' f' : ''));
      r.appendChild(el('span', '', rows[i].name));
      r.appendChild(el('b', '', '‹  ' + rows[i].val() + '  ›'));
      m.appendChild(r);
    }
    m.className = 'on';
  }
  function closeMenu() { P.menuOpen = false; $('menu').className = ''; showOsd(); }

  screens.player.key = function (k) {
    if (P.menuOpen) {
      if (k === 'up') { P.menuRow = clamp(P.menuRow - 1, 0, 2); }
      else if (k === 'down') { P.menuRow = clamp(P.menuRow + 1, 0, 2); }
      else if (k === 'left') { menuRows()[P.menuRow].change(-1); }
      else if (k === 'right') { menuRows()[P.menuRow].change(1); }
      else if (k === 'enter' || k === 'back') { closeMenu(); return true; }
      else { return false; }
      renderMenu(); showOsd(true);
      return true;
    }
    switch (k) {
      case 'enter': case 'playpause': togglePlay(); return true;
      case 'play': if (P.vid.paused) { togglePlay(); } return true;
      case 'pause': if (!P.vid.paused) { togglePlay(); } return true;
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
    }
    return '';
  }

  document.addEventListener('keydown', function (e) {
    var k = keyName(e);
    if (!k) { return; }
    var a = document.activeElement, typing = a && a.tagName === 'INPUT';
    if (k === 'backspace') { if (typing) { return; } k = 'back'; }
    if (k === 'playpause' && e.keyCode === 32 && typing) { return; }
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
      var tvKeys = ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaFastForward', 'MediaRewind', 'ColorF0Red'];
      for (var ki = 0; ki < tvKeys.length; ki++) { try { window.tizen.tvinputdevice.registerKey(tvKeys[ki]); } catch (e1) { /* ignore */ } }
    } catch (e2) { /* ignore */ }
  }

  $('go').addEventListener('click', function () { doSearch($('q').value); }, false);
  $('cfg').addEventListener('click', function () { go('settings'); }, false);
  go('search');
})();
