// Starts a fake upstream web server and the real proxy (App.js) and talks to it like a retro browser.
import { test, before, after } from 'node:test';
import assert                  from 'node:assert/strict';
import http                    from 'node:http';
import net                     from 'node:net';
import { spawn }               from 'node:child_process';
import { fileURLToPath }       from 'node:url';
import sharp                   from 'sharp';
import fs                      from 'node:fs';
import os                      from 'node:os';
import path                    from 'node:path';

const appDir = fileURLToPath(new URL('..', import.meta.url));
let upstream, retroUpstream, secUpstream, proxy, upPort, retroPort, secPort, proxyPort, pngBuf, gifBuf, homeDir;

const para = '<p>' + 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. '.repeat(8) + '</p>';
const pages = {
  '/': '<!DOCTYPE html><html><head><title>Home</title><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head><body>Home</body></html>',
  '/feed.xml': '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Test Feed</title><link>http://x/</link><description>D</description>' +
               '<item><title>Erste Meldung äöü</title><link>http://x/1</link><description>Hallo &amp; tschüß</description></item>' +
               '<item><title>Zweite</title><link>http://x/2</link></item><item><title>Dritte</title><link>http://x/3</link></item></channel></rss>',
  '/article': '<!DOCTYPE html><html><head><title>Article</title><meta property="og:image" content="/img.png"></head><body><nav>menu</nav><article><h1>Big news</h1>' +
              para.repeat(6) + '<img src="/img.png" width="2000"></article><script>x()</script></body></html>',
  '/page': '<!DOCTYPE html><html><head><title>Page</title></head><body><div class="c"><p>short</p><script>x()</script></div></body></html>'
};

// ~700 KB of links, nothing readability would call an article
const bigList = '<ul>' + Array.from({ length: 20000 }, (_, i) => '<li><a href="/item/' + i + '">Item number ' + i + '</a></li>').join('') + '</ul>';
pages['/big'] = '<!DOCTYPE html><html><head><title>Big</title></head><body>' + bigList + '</body></html>';
pages['/bigretro'] = '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 3.2 Final//EN"><html><head><title>Big retro</title></head><body>' + bigList + '</body></html>';

// WoltLab style forum index with RSS feed (links keep the path in the query string)
pages['/forum/'] = '<!DOCTYPE html><html><head><title>Forum</title><link rel="alternate" type="application/rss+xml" href="/forum/feed.xml"></head><body>' +
  '<h1>Forum</h1><div class="wbbBoardNodeList"><div class="wbbBoardNode wbbBoardNode--depth1"><a class="wbbBoardNode__link" href="index.php?board/3-pc-geos/">PC/GEOS</a>' +
  '<div class="wbbBoardNode__description">Alles rund um PC/GEOS</div></div></div><script>' + 'x();'.repeat(20000) + '</script></body></html>';
pages['/forum/feed.xml'] = '<?xml version="1.0"?><rss version="2.0"><channel><title>Themen</title>' +
  '<item><title>Net Puzzle</title><link>http://f.x/forum/index.php?thread/3213-net-puzzle/</link></item></channel></rss>';

// like www.thobipix.de: HTML 4.01, ISO-8859-1, RSS link, absolute https links
const retroPage = Buffer.from('<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN">\n<html><head>' +
  '<link rel="alternate" type="application/rss+xml" href="/feed.xml"><title>Retro</title></head>' +
  '<body bgcolor="white"><font face="arial">Datenschutzerkl\u00e4rung <a href="https://example.org/x">x</a></font></body></html>', 'latin1');

function freePort()
{
  return new Promise((resolve) =>
  {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

// plain HTTP/1.0-ish request through the proxy, like GEOS does it
function proxyGet(path, port = upPort)
{
  return new Promise((resolve, reject) =>
  {
    const req = http.request({ host: '127.0.0.1', port: proxyPort, path: 'http://127.0.0.1:' + port + path, method: 'GET' }, (res) =>
    {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ res, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

before(async () =>
{
  pngBuf = await sharp({ create: { width: 1000, height: 500, channels: 4, background: '#3366cc80' } }).png().toBuffer();
  gifBuf = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#ff0000' } }).gif().toBuffer();

  upPort = await freePort();
  proxyPort = await freePort();

  upstream = http.createServer((req, res) =>
  {
    const path = req.url.split('?')[0];
    if (path === '/img.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(pngBuf); }
    if (path === '/anim.gif') { res.writeHead(200, { 'Content-Type': 'image/gif' }); return res.end(gifBuf); }
    if (path === '/file.bin') { res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); return res.end(Buffer.alloc(5000, 7)); }
    if (pages[path] !== undefined)
    {
      const type = path.endsWith('.xml') ? 'application/rss+xml' : 'text/html; charset=utf-8';
      res.writeHead(200, { 'Content-Type': type });
      return res.end(pages[path]);
    }
    res.writeHead(404, { 'Content-Type': 'text/html' });
    res.end('nope');
  });
  await new Promise(r => upstream.listen(upPort, '127.0.0.1', r));

  // second site: retro page at the domain root, with a working RSS feed
  retroPort = await freePort();
  retroUpstream = http.createServer((req, res) =>
  {
    if (req.url === '/feed.xml') { res.writeHead(200, { 'Content-Type': 'application/rss+xml' }); return res.end(pages['/feed.xml']); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=ISO-8859-1' });
    res.end(retroPage);
  });
  await new Promise(r => retroUpstream.listen(retroPort, '127.0.0.1', r));

  // third site: sections with their own feeds, known only via the hint table ({path} pattern)
  secPort = await freePort();
  const secFeed = (title, extra = '') => '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>' + title + '</title><link>http://x/</link>' +
    [1, 2, 3].map(i => '<item><title>Item ' + i + ' of ' + title + '</title><link>http://x/' + i + '</link></item>').join('') + extra + '</channel></rss>';
  const walledItem = '<item><title>Walled &amp; famous</title><link>https://127.0.0.1:' + secPort + '/walled/meldung-1.html?utm=rss</link>' +
    '<description>Teaser of the walled article.</description></item>';
  secUpstream = http.createServer((req, res) =>
  {
    const html = (body) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!DOCTYPE html><html><head><title>S</title></head><body>' + body + '</body></html>'); };
    if (req.url === '/index~rss2.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end(secFeed('Home Feed', walledItem)); }
    if (req.url.startsWith('/walled/')) { res.writeHead(302, { Location: '/sonstiges/zustimmung/auswahl.html?from=' + encodeURIComponent(req.url) }); return res.end(); }
    if (req.url.startsWith('/sonstiges/zustimmung/')) return html('<p>Accept cookies</p><script>consent()</script>');
    if (req.url === '/inland/index~rss2.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end(secFeed('Inland Feed')); }
    if (req.url === '/inland/') { res.writeHead(301, { Location: '/inland' }); return res.end(); } // like tagesschau.de
    if (req.url.startsWith('/inland')) return html('<p>inland section page ' + req.url + '</p>');
    if (req.url.startsWith('/nofeed/')) return html('<p>section without feed</p>');
    if (req.url === '/thin/index~rss2.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); return res.end('<?xml version="1.0"?><rss version="2.0"><channel><title>Thin</title><item><title></title><link>http://x/a</link></item><item><title>About</title><link>http://x/b</link></item></channel></rss>'); }
    if (req.url.startsWith('/thin/')) return html('<p>thin section page</p>');
    res.writeHead(404, { 'Content-Type': 'text/html' });
    res.end('nope');
  });
  await new Promise(r => secUpstream.listen(secPort, '127.0.0.1', r));

  // own HOME with a hint table, so the proxy uses it instead of config/feedProxySheet.csv
  homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feedproxy-test-'));
  fs.mkdirSync(path.join(homeDir, '.feedProxy'));
  fs.writeFileSync(path.join(homeDir, '.feedProxy', 'feedProxySheet.csv'),
    'service,url,feedUrl\nSections,127.0.0.1:' + secPort + ',http://127.0.0.1:' + secPort + '{path}/index~rss2.xml\n');

  proxy = spawn(process.execPath, ['App.js', String(proxyPort)], { cwd: appDir, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, HOME: homeDir } });
  await new Promise((resolve, reject) =>
  {
    proxy.stdout.on('data', d => { if (String(d).includes('waiting for requests')) resolve(); });
    proxy.on('exit', code => reject(new Error('proxy exited ' + code)));
  });
});

after(() =>
{
  proxy?.kill();
  upstream?.close();
  retroUpstream?.close();
  secUpstream?.close();
  if (homeDir) fs.rmSync(homeDir, { recursive: true, force: true });
});

test('domain index is rendered from its RSS feed', async () =>
{
  const { res, body } = await proxyGet('/');
  const html = body.toString();
  assert.equal(res.headers['content-length'], String(body.length));
  assert.match(html, /<h1>Test Feed<\/h1>/);
  assert.match(html, /Erste Meldung &auml;&ouml;&uuml;/);
  assert.match(html, /Hallo &amp; tsch&uuml;&szlig;/);
  assert.match(html, /feedProxy=lA/);
  assert.match(html, /<\/table><\/body><\/html>$/);
});

test('retro pages are passed through instead of being replaced by their feed', async () =>
{
  const { res, body } = await proxyGet('/', retroPort);
  assert.equal(res.headers['content-type'], 'text/html; charset=iso-8859-1');
  assert.equal(res.headers['content-length'], String(body.length));
  const expected = Buffer.from(retroPage.toString('latin1').replace('https://', 'http://'), 'latin1');
  assert.deepEqual(body, expected); // original bytes, only links made http
});

test('big pages are shortened automatically, no warning page', async () =>
{
  const { res, body } = await proxyGet('/big');
  const html = body.toString();
  assert.equal(res.headers['content-length'], String(body.length));
  assert.ok(body.length <= 256 * 1024, 'too big: ' + body.length);
  assert.match(html, /Item number 0</);
  assert.match(html, /shortened by feedProxy/);
  assert.doesNotMatch(html, /Whoa|feedProxy=lP/);
});

test('too big retro pages are downcycled instead of passed through', async () =>
{
  const { body } = await proxyGet('/bigretro');
  const html = body.toString();
  assert.ok(body.length <= 256 * 1024, 'too big: ' + body.length);
  assert.doesNotMatch(html, /DTD HTML 3.2 Final/); // not the original page
  assert.match(html, /Item number 0</);
});

test('section pages use their own feed from the hint table', async () =>
{
  assert.match((await proxyGet('/', secPort)).body.toString(), /<h1>Home Feed<\/h1>/);
  assert.match((await proxyGet('/inland/', secPort)).body.toString(), /<h1>Inland Feed<\/h1>/);
  assert.match((await proxyGet('/inland', secPort)).body.toString(), /<h1>Inland Feed<\/h1>/); // redirect target

  const article = (await proxyGet('/inland/meldung-100.html', secPort)).body.toString();
  assert.match(article, /inland section page/);
  assert.doesNotMatch(article, /Inland Feed/);

  const linked = (await proxyGet('/inland/?feedProxy=lA', secPort)).body.toString(); // opened from a feed list
  assert.doesNotMatch(linked, /Inland Feed/);

  assert.match((await proxyGet('/nofeed/', secPort)).body.toString(), /section without feed/); // feed 404: normal page
  assert.match((await proxyGet('/thin/', secPort)).body.toString(), /thin section page/); // too few usable entries: normal page
});

test('WoltLab forum index: boards and latest topics from its feed', async () =>
{
  const { body } = await proxyGet('/forum/');
  const html = body.toString();
  assert.match(html, /<a href="http:\/\/127.0.0.1:\d+\/forum\/index.php\?board\/3-pc-geos\/">PC\/GEOS<\/a>/);
  assert.match(html, /Alles rund um PC\/GEOS/);
  assert.match(html, /<a href="http:\/\/f.x\/forum\/index.php\?thread\/3213-net-puzzle\/">Net Puzzle<\/a>/); // link not re-encoded
  assert.doesNotMatch(html, /x\(\);/);
  assert.ok(body.length < 5000);
});

test('articles behind a consent wall get a notice with the feed summary', async () =>
{
  const { res, body } = await proxyGet('/walled/meldung-1.html?feedProxy=lA', secPort);
  const html = body.toString();
  assert.equal(res.headers['content-length'], String(body.length));
  assert.match(html, /<h1>Walled &amp; famous<\/h1>/);
  assert.match(html, /Teaser of the walled article/);
  assert.match(html, /behind a consent wall/);
  assert.match(html, /<a href="http:\/\/127.0.0.1:\d+">Back to the 127.0.0.1 headlines<\/a>/);
  assert.doesNotMatch(html, /Accept cookies/);

  const unknown = (await proxyGet('/walled/unknown-2.html', secPort)).body.toString(); // not in the feed
  assert.match(unknown, /behind a consent wall/);
  assert.doesNotMatch(unknown, /Accept cookies|summary from/);
});

test('article page is reduced with readability', async () =>
{
  const { res, body } = await proxyGet('/article?feedProxy=lA');
  const html = body.toString();
  assert.equal(res.headers['content-length'], String(body.length));
  assert.match(html, /DTD HTML 3.2/);
  assert.match(html, /Lorem ipsum/);
  assert.equal((html.match(/img\.png/g) || []).length, 1); // og:image is in the article already: not shown twice
  assert.match(html, /width="384"/);
  assert.doesNotMatch(html, /<script/);
});

test('other pages are stripped', async () =>
{
  const { body } = await proxyGet('/page');
  const html = body.toString();
  assert.match(html, /<p>short<\/p>/);
  assert.doesNotMatch(html, /script|class=/);
});

test('images are converted to small GIFs with Content-Length', async () =>
{
  const { res, body } = await proxyGet('/img.png');
  assert.equal(res.headers['content-type'], 'image/gif');
  assert.equal(res.headers['content-length'], String(body.length));
  const meta = await sharp(body).metadata();
  assert.equal(meta.format, 'gif');
  assert.equal(meta.width, 384);
});

test('GIFs and binaries are passed through', async () =>
{
  const gif = await proxyGet('/anim.gif');
  assert.equal(gif.res.headers['content-type'], 'image/gif');
  assert.equal(gif.res.headers['content-length'], String(gifBuf.length));
  assert.deepEqual(gif.body, gifBuf);

  const bin = await proxyGet('/file.bin');
  assert.equal(bin.body.length, 5000);
});
