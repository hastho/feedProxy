// Starts a fake upstream web server and the real proxy (App.js) and talks to it like a retro browser.
import { test, before, after } from 'node:test';
import assert                  from 'node:assert/strict';
import http                    from 'node:http';
import net                     from 'node:net';
import { spawn }               from 'node:child_process';
import { fileURLToPath }       from 'node:url';
import sharp                   from 'sharp';

const appDir = fileURLToPath(new URL('..', import.meta.url));
let upstream, retroUpstream, proxy, upPort, retroPort, proxyPort, pngBuf, gifBuf;

const para = '<p>' + 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. '.repeat(8) + '</p>';
const pages = {
  '/': '<!DOCTYPE html><html><head><title>Home</title><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head><body>Home</body></html>',
  '/feed.xml': '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Test Feed</title><link>http://x/</link><description>D</description>' +
               '<item><title>Erste Meldung äöü</title><link>http://x/1</link><description>Hallo &amp; tschüß</description></item></channel></rss>',
  '/article': '<!DOCTYPE html><html><head><title>Article</title><meta property="og:image" content="/img.png"></head><body><nav>menu</nav><article><h1>Big news</h1>' +
              para.repeat(6) + '<img src="/img.png" width="2000"></article><script>x()</script></body></html>',
  '/page': '<!DOCTYPE html><html><head><title>Page</title></head><body><div class="c"><p>short</p><script>x()</script></div></body></html>'
};

// ~700 KB of links, nothing readability would call an article
const bigList = '<ul>' + Array.from({ length: 20000 }, (_, i) => '<li><a href="/item/' + i + '">Item number ' + i + '</a></li>').join('') + '</ul>';
pages['/big'] = '<!DOCTYPE html><html><head><title>Big</title></head><body>' + bigList + '</body></html>';
pages['/bigretro'] = '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 3.2 Final//EN"><html><head><title>Big retro</title></head><body>' + bigList + '</body></html>';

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

  proxy = spawn(process.execPath, ['App.js', String(proxyPort)], { cwd: appDir, stdio: ['ignore', 'pipe', 'inherit'] });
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

test('article page is reduced with readability', async () =>
{
  const { res, body } = await proxyGet('/article?feedProxy=lA');
  const html = body.toString();
  assert.equal(res.headers['content-length'], String(body.length));
  assert.match(html, /DTD HTML 3.2/);
  assert.match(html, /Lorem ipsum/);
  assert.match(html, /<img src="http:\/\/127.0.0.1:\d+\/img.png"><br>/); // og:image header picture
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
