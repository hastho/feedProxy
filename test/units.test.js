import { test }               from 'node:test';
import assert                 from 'node:assert/strict';
import sharp                  from 'sharp';

import * as tools             from '../lb/Tools.js';
import { FeedSniffer }        from '../lb/FeedSniffer.js';
import { FeedReader }         from '../lb/FeedReader.js';
import { Downcycler }         from '../lb/Downcycler.js';
import { ImageProcessor }     from '../lb/ImageProcessor.js';
import { MetadataScraper }    from '../lb/MetadataScraper.js';
import { TsvImp }             from '../lb/TsvImp.js';
import { BaseV }              from '../vw/BaseV.js';
import { FeedV }              from '../vw/FeedV.js';
import { ForumV }             from '../vw/ForumV.js';
import { WoltlabForum }       from '../lb/WoltlabForum.js';
import { geo256c }            from '../config/geo256c.js';
import { JSDOM }              from 'jsdom';

const prefs = {
  imagesSize: 384, imagesAsJpeg: false, encodingUTF8toAsciiAndEntities: true,
  encodingUseOlderHTMLEntities: true, outputLightOrDark: 'light', outputFontFace: 'Arial',
  downcycleTags: ['script', 'style', 'link', 'svg', 'picture', 'video', 'audio', 'object', 'embed'],
  downcycleAttrs: ['class', 'style', 'id'], downcycleDynAttrs: ['data-', 'aria-'], feedListLength: 2
};

test('reworkURL / tldFromUrl', () =>
{
  assert.equal(tools.reworkURL('http://www.zeit.de/'), 'https://www.zeit.de');
  assert.equal(tools.reworkURL('http://www.zeit.de:80/a/'), 'https://www.zeit.de/a/');
  assert.equal(tools.reworkURL('http://host:8080/x'), 'https://host:8080/x');
  assert.equal(tools.tldFromUrl('https://WWW.Zeit.de/a/b?c'), 'https://www.zeit.de');
});

test('consent wall redirects are detected', () =>
{
  const art = 'https://www.golem.de/news/x-2612-1.html';
  assert.equal(tools.isConsentRedirect(art, 'https://www.golem.de/sonstiges/zustimmung/auswahl.html?from=x'), true);
  assert.equal(tools.isConsentRedirect('https://news.yahoo.com/a', 'https://consent.yahoo.com/v2/collectConsent?sessionId=1'), true);
  assert.equal(tools.isConsentRedirect('https://a.b/x', 'https://a.b/gdpr/choice'), true);
  assert.equal(tools.isConsentRedirect(art, art), false);                                  // no redirect
  assert.equal(tools.isConsentRedirect('https://a.b/inland/', 'http://www.a.b/inland'), false); // only protocol/www/slash
  assert.equal(tools.isConsentRedirect('https://a.b/old', 'https://a.b/new-article'), false);   // ordinary redirect
});

test('feed entry is found by host and path', () =>
{
  const feed = { entries: [{ title: 'A', link: 'https://www.golem.de/news/a-1.html?utm=rss' }, { title: 'B', link: 'https://www.golem.de/news/b-2.html' }] };
  assert.equal(FeedReader.findEntry(feed, 'https://golem.de/news/b-2.html?feedProxy=lA').title, 'B');
  assert.equal(FeedReader.findEntry(feed, 'http://www.golem.de/news/a-1.html').title, 'A');
  assert.equal(FeedReader.findEntry(feed, 'https://www.golem.de/news/c-3.html'), null);
});

test('decodeText honours header charset and falls back', () =>
{
  const latin1 = Buffer.from([0x47, 0x72, 0xfc, 0xdf, 0x65]); // "Grüße" in ISO-8859-1
  assert.equal(tools.decodeText(latin1, 'text/html; charset=ISO-8859-1'), 'Grüße');
  assert.equal(tools.decodeText(Buffer.from('Grüße', 'utf8'), 'text/html; charset=bogus-enc'), 'Grüße');
});

test('hint table matches by host, not by substring', async () =>
{
  const table = new TsvImp().fromTSV('service,url,feedUrl\nWelt,welt.de,https://welt/feed\nIB,http://geos-infobase.de/WBB_317/index.php,https://ib/feed\n');
  const sniff = (url) => { const s = new FeedSniffer(url, null, table); s.checkHintTable(url); return s.feeds; };

  assert.deepEqual(sniff('https://www.welt.de'), ['https://welt/feed']);
  assert.deepEqual(sniff('https://umwelt.de'), []);
  assert.deepEqual(sniff('https://geos-infobase.de/WBB_317/index.php'), ['https://ib/feed']);
});

test('section feeds from hint table entries with {path}', () =>
{
  const table = new TsvImp().fromTSV('service,url,feedUrl\nTS,tagesschau.de,https://www.tagesschau.de{path}/index~rss2.xml\nWelt,welt.de,https://welt/feed\n');
  const section = (url) => new FeedSniffer(url, null, table).sectionFeed();
  const home = (url) => { const s = new FeedSniffer(url, null, table); s.checkHintTable(url); return s.feeds; };

  assert.deepEqual(home('https://www.tagesschau.de'), ['https://www.tagesschau.de/index~rss2.xml']);
  assert.equal(section('https://www.tagesschau.de/inland/'), 'https://www.tagesschau.de/inland/index~rss2.xml');
  assert.equal(section('https://www.tagesschau.de/ausland/europa/'), 'https://www.tagesschau.de/ausland/europa/index~rss2.xml');
  assert.equal(section('https://www.tagesschau.de/inland/meldung-100.html'), null); // article
  assert.equal(section('https://www.tagesschau.de/ausland'), 'https://www.tagesschau.de/ausland/index~rss2.xml'); // no slash
  assert.equal(section('https://www.tagesschau.de/inland/?x=1'), null);
  assert.equal(section('https://www.welt.de/politik/'), null); // fixed feed URLs are for the home page only
});

test('feed links in the DOM are resolved, broken ones ignored', () =>
{
  const doc = new JSDOM('<link rel="alternate" type="application/rss+xml" href="feed.xml"><link type="application/rss+xml">').window.document;
  const s = new FeedSniffer('https://a.b/c/', doc, []);
  s.checkTheDom('https://a.b/c/', doc);
  assert.deepEqual(s.feeds, ['https://a.b/c/feed.xml']);
});

test('metadata scraper copes with missing attributes', () =>
{
  const doc = new JSDOM('<!DOCTYPE html><meta property="og:title"><title> T </title><link rel="apple-touch-icon" href="/i.png">').window.document;
  const meta = new MetadataScraper('https://a.b/x', doc, prefs).get();
  assert.equal(meta.title, 'T');
  assert.equal(meta.image, 'https://a.b/i.png');
  assert.equal(meta.isHTML5, true);
});

test('retro doctypes are detected, XHTML and HTML5 are not', () =>
{
  const retro = (dt) => new MetadataScraper('https://a.b/', new JSDOM(dt + '<title>x</title>').window.document, prefs).get().isRetro;
  assert.equal(retro('<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 3.2 Final//EN">'), true);
  assert.equal(retro('<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN">'), true);
  assert.equal(retro('<!DOCTYPE html PUBLIC "-//IETF//DTD HTML 2.0//EN">'), true);
  assert.equal(retro('<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">'), false);
  assert.equal(retro('<!DOCTYPE html>'), false);
  assert.equal(retro(''), false);
});

test('downcycler strips page, keeps lazy and <picture> images', () =>
{
  const html = '<html><body><div class="x" data-foo="1" aria-label="l" metadata-keep="1">' +
    '<picture><source srcset="a.webp"><img src="pic.jpg" width="1200" height="800"></picture>' +
    '<img src="data:image/gif;base64,AAAA" data-src="lazy.jpg" width="50%">' +
    '<img src="data:image/gif;base64,AAAA">' +
    '<script>alert(1)</script><p style="color:red">Text</p></div></body></html>';

  const out = new Downcycler('https://a.b/', html, prefs).getStrippedPage();

  const chrome = '<html><body><a-menu><a href="/abo">Abo</a></a-menu><div role="navigation"><a href="/x">x</a></div>' +
    '<img src="/icons/comment.svg?v=1"><p>Inhalt</p></body></html>';
  const out2 = new Downcycler('https://a.b/', chrome, { ...prefs, downcycleTags: [...prefs.downcycleTags, 'nav'] }).getStrippedPage();
  assert.equal(out2, '<p>Inhalt</p>');

  assert.doesNotMatch(out, /script|class=|style=|data-foo|aria-label|picture|data:image/);
  assert.match(out, /metadata-keep/); // only prefixes are removed
  assert.match(out, /<img src="pic.jpg" width="384">/);
  assert.match(out, /<img src="lazy.jpg">/);
  assert.match(out, /<p>Text<\/p>/);
});

test('article view does not repeat title, lead image and excerpt', () =>
{
  const intro = 'Trotz Regen und Kaelte haben bundesweit Zehntausende fuer ein Pruefverfahren demonstriert. ';
  const text = '<p>' + 'Gemeinsam ein Zeichen setzen: Bundesweit sind Zehntausende Menschen auf die Strasse gegangen. '.repeat(6) + '</p>';
  const html = '<!DOCTYPE html><html><head><title>Bundesweite Proteste: Zehntausende fordern AfD-Pruefverfahren</title>' +
    '<meta name="description" content="' + intro + '"></head><body><nav>menu</nav><article>' +
    '<img src="https://img.x/16x7/demo-hamburg-110.jpg?width=1280" alt="Demo">' +
    '<h2><span>Demos in 40 Staedten</span> <span>Zehntausende fordern AfD-Pruefverfahren</span></h2>' +
    '<p><strong>' + intro + '</strong></p>' + text.repeat(4) + '<h2>Politologe: Widerstand ist mobilisierbar</h2>' + text + '</article></body></html>';

  const art = new Downcycler('https://www.tagesschau.de/inland/x-100.html', html, prefs).getArticle('https://img.x/16x9-big/demo-hamburg-110.jpg?width=1280');
  assert.equal(art.image, '');             // same picture (other crop) is in the article
  assert.equal(art.excerpt, '');           // excerpt is the first paragraph
  assert.doesNotMatch(art.content, /Demos in 40/);       // heading repeating the title removed
  assert.match(art.content, /Politologe: Widerstand/);  // other headings stay
  assert.equal((art.content.match(/demo-hamburg/g) || []).length, 1);

  const plain = '<!DOCTYPE html><html><head><title>Ganz anderer Titel hier</title></head><body><article>' + text.repeat(5) + '</article></body></html>';
  const art2 = new Downcycler('https://a.b/x.html', plain, prefs).getArticle('https://img.x/lead.jpg');
  assert.equal(art2.image, 'https://img.x/lead.jpg'); // article without own picture keeps the lead image
});

test('truncate cuts HTML without breaking tags', () =>
{
  const html = '<table><tr><td><p>' + 'abc '.repeat(50) + '</p><a href="/very/long/link">link</a></td></tr></table><p>end</p>';
  const out = Downcycler.truncate(html, 230);
  assert.ok(out.length < html.length);
  assert.doesNotMatch(out, /end/);
  assert.match(out, /<\/td><\/tr><\/tbody><\/table>$/); // open elements were closed
  assert.doesNotMatch(out, /<a href="\/very\/lo(?!ng\/link">)/); // no half tag
  assert.equal(Downcycler.truncate('<p>x</p>', 100), '<p>x</p>');
});

test('WoltLab topic page: posts, quotes, code, smilies, pagination', () =>
{
  const html = '<!DOCTYPE html><html><head><link rel="alternate" type="application/rss+xml" href="index.php?board-feed/3/"></head><body>' +
    '<nav class="breadcrumbs"><a href="/WBB/forum/">Forum</a><a href="/WBB/forum/index.php?board/3-pc-geos/">PC/GEOS</a></nav>' +
    '<h1 class="contentTitle">Pi/GEOS</h1><woltlab-core-pagination page="2" count="9" url="https://f.x/WBB/forum/index.php?thread/7-pi/"></woltlab-core-pagination>' +
    '<article class="wbbPost message" data-object-id="1"><div class="messageAuthor"><span class="badge">Online</span><a class="username userLink"><span>t.hass</span></a><div class="userTitle">Profi</div></div>' +
    '<a class="messagePublicationTime"><woltlab-core-date-time date="2026">26. April 2025</woltlab-core-date-time></a>' +
    '<div class="messageText"><p>Hallo <img src="/s.png" alt=":D" class="smiley"></p>' +
    '<blockquote class="quoteBox"><div class="quoteBoxIcon"><img src="/a.jpg"></div><div class="quoteBoxTitle"><a href="#">Zitat von hans</a></div><div class="quoteBoxContent"><p>quoted</p></div></blockquote>' +
    '<div class="codeBox"><div class="codeBoxHeader">Code</div><pre class="codeBoxCode"><code><span class="codeBoxLine"><a class="lineAnchor"></a><span>a &lt; b </span></span><span class="codeBoxLine"><span>c</span></span></code></pre></div></div>' +
    '<section><li class="attachmentThumbnail"><a href="index.php?attachment/1-x/"><img src="index.php?attachment/1-x/&thumbnail=1"></a></li></section></article>' +
    '<article class="wbbPost message"><div class="messageAuthor"><a class="username">Anzeige</a></div><div class="messageText">Werbung</div></article></body></html>';

  const doc = new JSDOM(html, { url: 'https://f.x/WBB/forum/index.php?thread/7-pi/&pageNo=2' }).window.document;
  assert.ok(WoltlabForum.detect(doc));
  const forum = new WoltlabForum('https://f.x/WBB/forum/index.php?thread/7-pi/&pageNo=2', doc, prefs);
  assert.equal(forum.kind(), 'thread');
  assert.equal(forum.title(), 'Pi/GEOS');
  assert.equal(forum.feedUrl(), 'https://f.x/WBB/forum/index.php?board-feed/3/');
  assert.deepEqual(forum.breadcrumbs().map(b => b.title), ['Forum', 'PC/GEOS']);

  const posts = forum.posts();
  assert.equal(posts.length, 1); // advert skipped
  const [post] = posts;
  assert.equal(post.author, 't.hass');
  assert.equal(post.date, '26. April 2025');
  assert.match(post.html, /Hallo :D/);
  assert.match(post.html, /<p><i>Zitat von hans<\/i><\/p>/);
  assert.match(post.html, /<pre>a &lt; b\nc<\/pre>/);
  assert.doesNotMatch(post.html, /class=|lineAnchor|a\.jpg|woltlab-core/);
  assert.equal(post.attachments[0].url, 'https://f.x/WBB/forum/index.php?attachment/1-x/');

  const view = new ForumV(prefs);
  const out = view.draw({ title: forum.title(), breadcrumbs: forum.breadcrumbs(), pagination: forum.pagination() }, view.renderPosts([post]));
  assert.match(out, /<a href="http:\/\/f.x\/WBB\/forum\/index.php\?thread\/7-pi\/">1<\/a> <b>2<\/b> <a href="[^"]*pageNo=3">3<\/a>/);
  assert.match(out, /\.\.\. <a href="[^"]*pageNo=9">9<\/a>/);
});

test('feedProxy parameter is appended without re-encoding the query', () =>
{
  const v = new BaseV(prefs);
  assert.equal(v.setUrlFeedProxyParam('https://a.b/index.php?thread/1-x/', 'lA'), 'https://a.b/index.php?thread/1-x/&feedProxy=lA');
  assert.equal(v.setUrlFeedProxyParam('https://a.b/p?feedProxy=lP#c', 'lA'), 'https://a.b/p?feedProxy=lA#c');
  assert.equal(v.setUrlFeedProxyParam('https://a.b/x', 'lA'), 'https://a.b/x?feedProxy=lA');
});

test('dates are shown as German dates in German time', () =>
{
  const v = new BaseV(prefs);
  assert.equal(v.formatDate('2026-12-12T14:23:02.000Z'), '12.12.2026, 15:23 Uhr'); // winter time
  assert.equal(v.formatDate('2026-07-01T14:23:02.000Z'), '01.07.2026, 16:23 Uhr'); // summer time
  assert.equal(v.formatDate('Mon, 01 Jan 2024 10:00:00 GMT'), '01.01.2024, 11:00 Uhr');
  assert.equal(v.formatDate('irgendwann'), 'irgendwann');
  assert.equal(v.formatDate(''), '');
});

test('views produce valid, escaped, ASCII-only HTML', () =>
{
  const v = new BaseV(prefs);
  assert.match(v.closePage(), /<\/table><\/body>/);
  assert.equal(v.transformEncoding('Grüße – „x“ €'), 'Gr&uuml;&szlig;e - &quot;x&quot; EUR');

  const html = new FeedV(prefs).draw({
    title: 'A & B', link: 'https://a.b/', description: '<b>desc</b>',
    entries: [
      { title: '<1>', link: 'https://a.b/1', description: 'x < y', published: '' },
      { title: 'no link', link: '' },
      { title: 'cut off', link: 'https://a.b/3' }
    ]
  });
  assert.match(html, /<h1>A &amp; B<\/h1>/);
  assert.match(html, /<a href="http:\/\/a.b\/1\?feedProxy=lA">&lt;1&gt;<\/a>/);
  assert.match(html, /x &lt; y/);
  assert.doesNotMatch(html, /undefined|cut off/);
  assert.match(html, /^[\x00-\x7f]*$/);
});

test('image processor: resize, flatten alpha, GEOS palette, GIF', async () =>
{
  // colourful RGBA gradient, so many palette entries are used
  const w = 1600, h = 900, px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
  {
    const i = (y * w + x) * 4;
    px[i] = x * 255 / w; px[i + 1] = y * 255 / h; px[i + 2] = (x + y) % 256; px[i + 3] = (x < w / 2) ? 255 : 128;
  }
  const png = await sharp(px, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();

  const gif = await new ImageProcessor(prefs).get(png);
  const meta = await sharp(gif).metadata();
  assert.equal(meta.format, 'gif');
  assert.equal(meta.width, 384);

  const { data, info } = await sharp(gif).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const palette = new Set(geo256c.map(c => c.join(',')));
  for (let i = 0; i < data.length; i += info.channels)
  {
    assert.ok(palette.has(data[i] + ',' + data[i + 1] + ',' + data[i + 2]), 'pixel colour not in GEOS palette: ' + [data[i], data[i + 1], data[i + 2], info.channels, i]);
  }

  const small = await sharp({ create: { width: 100, height: 50, channels: 3, background: '#808080' } }).jpeg().toBuffer();
  const out = await new ImageProcessor({ ...prefs, imagesAsJpeg: true }).get(small);
  assert.equal((await sharp(out).metadata()).width, 100); // never enlarged
});

test('letters outside Latin-1 fall back to their base letter instead of "_"', () =>
{
  const v = new BaseV({ encodingUTF8toAsciiAndEntities: true, encodingUseOlderHTMLEntities: true });
  assert.equal(v.transformEncoding('Barić, Čupić, Łódź, Müller'), 'Baric, Cupic, L&oacute;dz, M&uuml;ller');
  assert.equal(v.transformEncoding('a ─ b'), 'a _ b'); // no letter and no entity: still "_"
});

test('hint rows with a path and a fixed feed apply to exactly that page, prefixes match whole segments', () =>
{
  const table = [
    { url: 'bbc.com/news',     feedUrl: 'https://feeds.example/{path}/rss.xml' },
    { url: 'bbc.com/business', feedUrl: 'https://feeds.example/news/business/rss.xml' },
    { url: 'bbc.com',          feedUrl: 'https://feeds.example/news/rss.xml' },
  ];
  const section = (u) => new FeedSniffer(u, null, table).sectionFeed();

  assert.equal(section('https://www.bbc.com/business'), 'https://feeds.example/news/business/rss.xml');
  assert.equal(section('https://www.bbc.com/business/'), 'https://feeds.example/news/business/rss.xml');
  assert.equal(section('https://www.bbc.com/business/articles/c123'), null); // an article, not the section
  assert.equal(section('https://www.bbc.com/travel'), null);                 // host-only row: home page only
  assert.equal(section('https://www.bbc.com/newsround'), null);              // not below /news
  assert.equal(section('https://www.bbc.com/news/world'), 'https://feeds.example//news/world/rss.xml');
  assert.equal(new FeedSniffer('https://www.bbc.com', null, table).findHint('https://www.bbc.com').feedUrl,
               'https://feeds.example/news/rss.xml');
});

test('feed texts lose style and script blocks with their content', () =>
{
  const v = new BaseV({ encodingUTF8toAsciiAndEntities: true, encodingUseOlderHTMLEntities: true });
  assert.equal(v.HTML2Text('Doppelkirche.<style data-mw="1">.mw-parser-output ol{margin:0}</style> Mehr<script>x()</script>'),
               'Doppelkirche. Mehr');
  assert.equal(v.transformEncoding('Doppel\u00adkirche'), 'Doppelkirche'); // soft hyphens dropped
});

test('feed XML loses style blocks inside entry HTML, raw and escaped', () =>
{
  const xml = '<summary type="html">Kirche.&lt;style data-mw="1"&gt;.mw-parser-output ol{margin:0}&lt;/style&gt; Mehr</summary>' +
              '<description><![CDATA[Text<style>p{x:y}</style> Ende]]></description>';
  assert.equal(FeedReader.stripStyleBlocks(xml),
               '<summary type="html">Kirche. Mehr</summary><description><![CDATA[Text Ende]]></description>');
});

test('language switcher lists are removed, ordinary lists stay', () =>
{
  const langs = ['de', 'fr', 'es', 'it', 'nl', 'pl'].map(l => `<li><a href="https://${l}.example.org/" hreflang="${l}">${l}</a></li>`).join('');
  const html = `<html><body><ul id="langs">${langs}</ul><ul id="plain"><li><a href="/a">A</a></li><li>B</li><li>C</li><li>D</li><li>E</li></ul></body></html>`;
  const doc = new JSDOM(html).window.document;
  new Downcycler('https://example.org/', doc, {}).removeClutter(doc);
  assert.equal(doc.getElementById('langs'), null);
  assert.ok(doc.getElementById('plain'));
});
