// Tiny fake Invidious instance for local testing: node test/mock-invidious.js [port]
var http = require('http'), fs = require('fs'), url = require('url');
var port = +process.argv[2] || 4000, video = process.argv[3] || __dirname + '/sample.webm';
function send(res, code, body, type) {
  res.writeHead(code, { 'Access-Control-Allow-Origin': '*', 'Content-Type': type || 'application/json' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
var svg = function (id) { var h = (parseInt(id.replace(/\D/g, '') || '1', 10) * 47) % 360; return '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="hsl(' + h + ',50%,35%)"/><text x="160" y="100" font-size="36" fill="#fff" text-anchor="middle">' + id + '</text></svg>'; };
http.createServer(function (req, res) {
  var u = url.parse(req.url, true), p = u.pathname;
  if (p === '/api/v1/search') {
    var page = +u.query.page || 1, type = u.query.type || 'video', out = [];
    var channels = [
      { type: 'channel', author: 'Chan A', authorId: 'UCaaa', authorThumbnails: [{ url: '/ggpht/a=s100', width: 100 }, { url: 'https://yt3.ggpht.com/x=s176', width: 176 }], subCount: 12345, videoCount: 42 },
      { type: 'channel', author: 'Zed Channel', authorId: 'UCzzz', authorThumbnails: [{ url: 'https://evil.example/a.jpg', width: 176 }], subCount: 99, videoCount: 3 }
    ];
    if (type === 'channel') { return send(res, 200, page === 1 ? channels : []); }
    if (page > 3) { return send(res, 200, []); }
    for (var i = 0; i < 20; i++) {
      var n = (page - 1) * 20 + i;
      out.push({ type: 'video', title: 'Result ' + n + ' for ' + u.query.q + ' \u2013 a reasonably long title that wraps onto two lines', videoId: 'vid' + n, author: 'Chan A', authorId: 'UCaaa', lengthSeconds: 60 + n * 37, viewCount: n * 123457, publishedText: n + ' days ago' });
    }
    if (type === 'all' && page === 1) { out.push(channels[0], channels[1], { type: 'playlist', title: 'ignored playlist', playlistId: 'PL1' }); }
    return send(res, 200, out);
  }
  var cm = /^\/api\/v1\/channels\/([^\/]+)(\/videos)?$/.exec(p);
  if (cm) {
    if (!cm[2]) { return send(res, 200, { author: 'Chan A', authorId: cm[1], subCount: 12345, authorThumbnails: [{ url: '/ggpht/a=s176', width: 176 }] }); }
    var second = u.query.continuation === 'c2', vids = [];
    for (var j = 0; j < 10; j++) { vids.push({ type: 'video', title: 'Channel video ' + (second ? 10 + j : j), videoId: 'cv' + (second ? 10 + j : j), author: 'Chan A', authorId: cm[1], lengthSeconds: 100 + j, viewCount: 1000 * j, publishedText: j + ' days ago' }); }
    return send(res, 200, { videos: vids, continuation: second ? '' : 'c2' });
  }
  if (p.indexOf('/ggpht/') === 0) { return send(res, 200, svg('av'), 'image/svg+xml'); }
  if (p.indexOf('/api/v1/videos/') === 0) {
    return send(res, 200, { title: 'Playing ' + p.split('/').pop(), author: 'Channel X', lengthSeconds: 10, liveNow: false,
      formatStreams: [{ itag: '18', qualityLabel: '360p', container: 'mp4', type: 'video/webm' }, { itag: '22', qualityLabel: '720p', container: 'mp4', type: 'video/webm' }],
      captions: [{ label: 'English', language_code: 'en', url: '/api/v1/captions/x?label=English' }] });
  }
  if (p.indexOf('/api/v1/captions/') === 0) { return send(res, 200, 'WEBVTT\n\n00:00:00.000 --> 00:00:30.000\nHello <i>subtitle</i>\n', 'text/vtt'); }
  if (p.indexOf('/api/skipSegments/') === 0) {
    return send(res, 200, [
      { videoID: 'someoneelse', segments: [{ category: 'sponsor', actionType: 'skip', segment: [1, 2], UUID: 'x' }] },
      { videoID: 'vid13', segments: [{ category: 'sponsor', actionType: 'skip', segment: [2, 5], UUID: 'u1' }] }
    ]);
  }
  if (p === '/api/v1/stats') { return send(res, 200, { version: 'mock' }); }
  if (p === '/latest_version') {
    var buf = fs.readFileSync(video), range = req.headers.range;
    if (range) {
      var m = /bytes=(\d+)-(\d*)/.exec(range), s0 = +m[1], e0 = m[2] ? +m[2] : buf.length - 1;
      res.writeHead(206, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Range': 'bytes ' + s0 + '-' + e0 + '/' + buf.length, 'Content-Length': e0 - s0 + 1 });
      return res.end(buf.slice(s0, e0 + 1));
    }
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Length': buf.length });
    return res.end(buf);
  }
  if (p.indexOf('/vi/') === 0) { return send(res, 200, svg(p.split('/')[2]), 'image/svg+xml'); }
  send(res, 404, { error: 'nope' });
}).listen(port, function () { console.log('mock invidious on ' + port); });
