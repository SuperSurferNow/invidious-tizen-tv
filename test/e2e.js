// End-to-end smoke test: node test/e2e.js  (needs playwright + test/sample.mp4)
var playwright = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), cp = require('child_process');
var out = process.env.SHOTS || '/tmp/invtv-shots';
fs.mkdirSync(out, { recursive: true });
var appDir = path.join(__dirname, '..', 'app');
var mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png' };
var web = http.createServer(function (q, r) {
  var f = path.join(appDir, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  fs.readFile(f, function (e, d) { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': mime[f.split('.').pop()] || 'text/plain' }); r.end(d); });
}).listen(8099);
var mock = cp.spawn('node', [path.join(__dirname, 'mock-invidious.js'), '4099']);
function ok(c, m) { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) { process.exitCode = 1; } }
(async function () {
  await new Promise(function (r) { setTimeout(r, 600); });
  var b = await playwright.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  var ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  await ctx.addInitScript(function () { localStorage.setItem('invtv.instance', 'http://localhost:4099'); localStorage.setItem('invtv.sbapi', 'http://localhost:4099'); });
  var pg = await ctx.newPage(), errs = [], reqs = [];
  pg.on('request', function (r) { reqs.push(r.url()); });
  pg.on('pageerror', function (e) { errs.push(String(e)); });
  pg.on('console', function (m) { if (m.type() === 'error' && !/ERR_TUNNEL|ERR_CONNECTION_REFUSED|404/.test(m.text())) { errs.push(m.text()); } });
  var key = function (k) { return pg.keyboard.press(k); }, wait = function (ms) { return pg.waitForTimeout(ms); };
  await pg.goto('http://localhost:8099/');
  await pg.screenshot({ path: out + '/1-search.png' });
  await pg.keyboard.type('cats');
  await key('Enter'); await wait(1000);
  var n = await pg.locator('.card').count();
  ok(n === 22, 'search shows 20 videos + 2 channels (playlist filtered), got ' + n);
  await pg.screenshot({ path: out + '/2-results.png' });
  await key('ArrowRight'); await key('ArrowDown'); await key('ArrowDown'); await key('ArrowDown'); await key('ArrowDown'); await wait(800); await key('ArrowUp'); await wait(200);
  n = await pg.locator('.card').count();
  ok(n > 22, 'infinite scroll loaded more, now ' + n);
  await pg.screenshot({ path: out + '/3-scrolled.png' });
  await key('Enter'); await wait(1500);
  ok(await pg.evaluate(function () { return document.getElementById('s-player').classList.contains('on'); }), 'player screen open');
  var src = await pg.evaluate(function () { return document.getElementById('vid').src; });
  ok(/itag=22/.test(src) && /local=true/.test(src), 'best quality + local proxy used: ' + src);
  var t = await pg.evaluate(function () { var v = document.getElementById('vid'); return [v.readyState, v.paused, v.currentTime, v.error && v.error.code]; });
  console.log('video state', JSON.stringify(t));
  await pg.screenshot({ path: out + '/4-player.png' });
  await key('Enter'); await wait(300);
  ok(await pg.evaluate(function () { return document.getElementById('vid').paused; }), 'enter pauses');
  await key('ArrowRight'); await key('ArrowRight'); await wait(900);
  await key('ArrowDown'); await key('ArrowDown'); await key('ArrowRight'); await wait(400);
  await pg.screenshot({ path: out + '/5-menu.png' });
  await key('Enter'); await key('Enter'); await wait(300); await key('Escape'); await wait(500);
  ok(await pg.evaluate(function () { return document.getElementById('s-results').classList.contains('on'); }), 'back returns to results');
  var focused = await pg.evaluate(function () { return document.querySelector('.card.f').getAttribute('data-i'); });
  ok(focused === '13', 'focus restored on same card (' + focused + ')');
  // ---- SponsorBlock: segment 2s-5s of vid13 must be skipped automatically
  var sbReq = reqs.filter(function (u) { return /skipSegments/.test(u); })[0] || '';
  var want = require('crypto').createHash('sha256').update('vid13').digest('hex').slice(0, 4);
  ok(sbReq.indexOf('/api/skipSegments/' + want + '?') > 0, 'SponsorBlock uses 4-char hash prefix ' + want + ' (never the video id): ' + sbReq.replace('http://localhost:4099', ''));
  ok(!reqs.some(function (u) { return /skipSegments.*vid13/.test(u); }), 'video id is not sent to SponsorBlock');
  await key('Enter'); await wait(2600);  // replay vid13 from the start; passes t=2 -> should jump to >=5
  var tt = await pg.evaluate(function () { return document.getElementById('vid').currentTime; });
  ok(tt >= 5, 'SponsorBlock skipped the sponsor segment (t=' + tt.toFixed(2) + ')');
  ok(await pg.locator('#p-marks i').count() === 1, 'segment mark drawn on progress bar');
  await pg.screenshot({ path: out + '/7-sb.png' });
  await key('Escape'); await wait(400);
  // ---- search filters: Up to bar, Right x1 (Sort), Enter cycles to Newest and re-queries
  await key('ArrowUp'); await key('ArrowUp'); await key('ArrowUp'); await key('ArrowUp'); await key('ArrowUp'); await wait(200);
  await key('ArrowRight'); await key('ArrowRight'); await key('Enter'); await wait(900);
  ok(reqs.some(function (u) { return /search\?.*sort_by=upload_date/.test(u); }), 'sort filter sent sort_by=upload_date');
  await pg.screenshot({ path: out + '/8-filters.png' });
  ok(await pg.locator('.card').count() === 22, 'results reloaded after filter change');
  await key('ArrowRight'); await key('Enter'); await key('ArrowRight'); await key('Enter'); await wait(900);
  ok(reqs.some(function (u) { return /date=today/.test(u) && /duration=short/.test(u); }), 'date + duration filters sent');
  // ---- HD engine (AVPlay) with a fake TV player, in a fresh page
  var pg2 = await ctx.newPage(); var avlog = [];
  await pg2.exposeFunction('avLog', function (m) { avlog.push(m); });
  await pg2.addInitScript(function () {
    var listener = null, t = 0, timer = null, fail = !!localStorage.getItem('fakeavfail');
    window.webapis = { avplay: {
      open: function (u) { avLog('open ' + u); }, close: function () { avLog('close'); }, stop: function () { clearInterval(timer); avLog('stop'); },
      setDisplayRect: function () {}, setListener: function (l) { listener = l; },
      prepareAsync: function (ok, bad) { setTimeout(fail ? bad : ok, 50); },
      play: function () { avLog('play'); clearInterval(timer); timer = setInterval(function () { t += 250; listener.oncurrentplaytime(t); }, 250); },
      pause: function () { avLog('pause'); clearInterval(timer); }, getDuration: function () { return 60000; },
      seekTo: function (ms, a) { avLog('seek ' + ms); t = ms; if (a) { a(); } }
    } };
  });
  await pg2.goto('http://localhost:8099/');
  await pg2.keyboard.type('dogs'); await pg2.keyboard.press('Enter'); await pg2.waitForTimeout(900);
  await pg2.keyboard.press('Enter'); await pg2.waitForTimeout(700);
  // default is still progressive (safe); pick HD adaptive in the menu
  await pg2.keyboard.press('ArrowDown'); await pg2.keyboard.press('ArrowLeft'); await pg2.keyboard.press('ArrowLeft'); await pg2.waitForTimeout(900);
  ok(avlog.some(function (l) { return /open .*\/api\/manifest\/dash\/id\/vid0\?local=true/.test(l); }), 'HD choice opens the DASH manifest via the instance proxy in AVPlay');
  ok(await pg2.evaluate(function () { return document.documentElement.classList.contains('av'); }), 'page turns transparent for the native video plane');
  await pg2.waitForTimeout(1000);
  await pg2.keyboard.press('Escape'); await pg2.keyboard.press('Enter'); await pg2.waitForTimeout(300);
  ok(avlog.indexOf('pause') >= 0, 'OK pauses AVPlay');
  await pg2.screenshot({ path: out + '/9-hd.png' });
  await pg2.keyboard.press('Escape'); await pg2.waitForTimeout(300);
  ok(avlog.indexOf('stop') >= 0 && avlog.indexOf('close') >= 0, 'leaving player stops + closes AVPlay');
  // HD preference remembered, and a failing AVPlay falls back to the progressive stream
  var pg3 = await ctx.newPage(); avlog.length = 0;
  await pg3.exposeFunction('avLog', function (m) { avlog.push(m); });
  await pg3.addInitScript(function () {
    localStorage.setItem('fakeavfail', '1'); localStorage.setItem('invtv.hd', '1');
    window.webapis = { avplay: { open: function () {}, close: function () {}, stop: function () {}, setDisplayRect: function () {}, setListener: function () {},
      prepareAsync: function (ok, bad) { setTimeout(bad, 50); }, play: function () {}, pause: function () {}, getDuration: function () { return 0; }, seekTo: function () {} } };
  });
  await pg3.goto('http://localhost:8099/');
  await pg3.keyboard.type('x'); await pg3.keyboard.press('Enter'); await pg3.waitForTimeout(900);
  await pg3.keyboard.press('Enter'); await pg3.waitForTimeout(1800);
  var fb = await pg3.evaluate(function () { var v = document.getElementById('vid'); return [v.src, v.readyState, document.documentElement.classList.contains('av')]; });
  ok(/itag=22/.test(fb[0]) && fb[1] >= 2 && !fb[2], 'failing AVPlay falls back to HTML5 progressive playback: ' + JSON.stringify(fb));
  await pg3.close(); await pg2.close();
  await pg.bringToFront();
  // ================= channels + following =================
  var pg5 = await ctx.newPage(), reqs5 = [];
  pg5.on('request', function (r) { reqs5.push(r.url()); });
  var k5 = function (k) { return pg5.keyboard.press(k); };
  var red = function () { return pg5.evaluate(function () { var e = new KeyboardEvent('keydown', { bubbles: true }); Object.defineProperty(e, 'keyCode', { get: function () { return 403; } }); document.dispatchEvent(e); }); };
  var store5 = function () { return pg5.evaluate(function () { return JSON.parse(localStorage.getItem('invtv.follows') || '[]'); }); };
  await pg5.goto('http://localhost:8099/');
  await pg5.keyboard.type('cats'); await k5('Enter'); await pg5.waitForTimeout(1000);
  ok(reqs5.some(function (u) { return /search\?type=all/.test(u); }), 'default search asks for videos + channels (type=all)');
  ok(await pg5.locator('.card.chan').count() === 2, 'channel cards shown in search results');
  var avBg = await pg5.evaluate(function () { return document.querySelector('.card.chan .avatar').style.backgroundImage; });
  ok(/localhost:4099\/ggpht\/x=s176/.test(avBg), 'ggpht avatar is rewritten to the instance proxy: ' + avBg);
  ok(await pg5.locator('.card.chan').nth(1).locator('.avatar').innerText() === 'Z', 'third-party avatar replaced by a letter');
  ok(!reqs5.some(function (u) { return /evil\.example|yt3\.ggpht/.test(u); }), 'no request ever made to Google or any third-party host');
  // go to the first channel card (index 20): five rows down
  for (var q = 0; q < 5; q++) { await k5('ArrowDown'); }
  await k5('Enter'); await pg5.waitForTimeout(900);
  ok(/Chan A/.test(await pg5.locator('#r-title').innerText()), 'channel page opened');
  ok(await pg5.locator('.card').count() === 10, 'channel shows its own videos (10 on first page)');
  ok(reqs5.some(function (u) { return /channels\/UCaaa\/videos\?sort_by=newest/.test(u); }), 'channel videos requested, newest first');
  await pg5.waitForTimeout(300);
  ok(/12\.3K subscribers/.test(await pg5.locator('#r-title').innerText()), 'subscriber count from channel info');
  for (var q2 = 0; q2 < 3; q2++) { await k5('ArrowDown'); }
  await pg5.waitForTimeout(700);
  ok(await pg5.locator('.card').count() === 20, 'channel pagination via continuation loaded the next 10');
  await pg5.screenshot({ path: out + '/10-channel.png' });
  // follow from the bar
  for (var q3 = 0; q3 < 4; q3++) { await k5('ArrowUp'); }
  await k5('ArrowRight'); await k5('Enter'); await pg5.waitForTimeout(200);
  ok((await store5()).length === 1 && (await store5())[0].id === 'UCaaa', 'channel followed and stored locally');
  ok(/Following/.test(await pg5.locator('#f-follow').innerText()), 'follow button shows state');
  // back unwinds to search results, same card focused
  await k5('Escape'); await pg5.waitForTimeout(300);
  ok(/cats/.test(await pg5.locator('#r-title').innerText()) && await pg5.locator('.card.f').getAttribute('data-i') === '20', 'Back returns to the search results with focus on the channel card');
  ok(await pg5.locator('.card.chan .fav').count() === 1, 'followed channel is badged in results');
  // Following list from the home screen
  await k5('Escape'); await pg5.waitForTimeout(200);
  await k5('ArrowRight'); await k5('ArrowRight'); await k5('Enter'); await pg5.waitForTimeout(400);
  ok(/Following/.test(await pg5.locator('#r-title').innerText()) && await pg5.locator('.card.chan').count() === 1, 'Following list shows the followed channel');
  await pg5.screenshot({ path: out + '/11-following.png' });
  await k5('Enter'); await pg5.waitForTimeout(700);
  ok(/Chan A/.test(await pg5.locator('#r-title').innerText()) && await pg5.locator('.card').count() === 10, 'opening a followed channel shows its videos');
  await k5('Escape'); await pg5.waitForTimeout(300);
  await red(); await pg5.waitForTimeout(300);
  ok((await store5()).length === 0 && await pg5.locator('.card').count() === 0, 'RED in the Following list unfollows');
  // type filter -> Channels only
  await k5('Escape'); await pg5.waitForTimeout(200);
  await pg5.locator('#q').fill('dogs'); await k5('Enter'); await pg5.waitForTimeout(800);
  await k5('ArrowUp'); await k5('ArrowRight'); await k5('Enter'); await k5('Enter'); await pg5.waitForTimeout(800);
  ok(reqs5.some(function (u) { return /search\?type=channel/.test(u); }) && await pg5.locator('.card.chan').count() === 2 && await pg5.locator('.card:not(.chan)').count() === 0, 'type filter: channels only');
  // follow + open channel from the player menu
  await k5('Escape'); await k5('Escape'); await pg5.waitForTimeout(200);
  await pg5.locator('#q').fill('birds'); await k5('Enter'); await pg5.waitForTimeout(900);
  await k5('Enter'); await pg5.waitForTimeout(900);
  await k5('ArrowDown');
  for (var q4 = 0; q4 < 4; q4++) { await k5('ArrowDown'); }
  await k5('ArrowRight'); await pg5.waitForTimeout(150);
  ok((await store5()).length === 1, 'player menu: Follow channel works');
  await pg5.screenshot({ path: out + '/12-player-menu.png' });
  await k5('ArrowDown'); await k5('Enter'); await pg5.waitForTimeout(800);
  ok(/Chan A/.test(await pg5.locator('#r-title').innerText()) && await pg5.evaluate(function () { return document.getElementById('s-results').classList.contains('on'); }), 'player menu: Channel opens the channel page');
  await k5('Escape'); await pg5.waitForTimeout(300);
  ok(/birds/.test(await pg5.locator('#r-title').innerText()), 'Back from that channel returns to the search the video came from');
  await pg5.close();
  await pg.bringToFront();
  await key('Escape'); await wait(200);
  await key('ArrowRight'); await key('ArrowRight'); await key('ArrowRight'); await key('Enter'); await wait(1200);
  await pg.screenshot({ path: out + '/6-settings.png' });
  ok(await pg.evaluate(function () { return document.getElementById('s-settings').classList.contains('on'); }), 'settings open');
  ok(errs.length === 0, 'no console/page errors ' + errs.join(' | '));
  await b.close(); web.close(); mock.kill();
})().catch(function (e) { console.error(e); process.exitCode = 1; web.close(); mock.kill(); });
