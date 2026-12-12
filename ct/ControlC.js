import os                     from 'os';
import fs                     from 'fs';
import { Readable }           from 'stream';

import * as tools             from '../lb/Tools.js';
import { TsvImp }             from '../lb/TsvImp.js';
import { FeedSniffer }        from '../lb/FeedSniffer.js';

import { FeedReader }         from '../lb/FeedReader.js';
import { ImageProcessor }     from '../lb/ImageProcessor.js';
import { Downcycler }         from '../lb/Downcycler.js';
import { WoltlabForum }       from '../lb/WoltlabForum.js';

import { StrippedV }          from '../vw/StrippedV.js';
import { FeedV }              from '../vw/FeedV.js';
import { ArticleV }           from '../vw/ArticleV.js';
import { ForumV }             from '../vw/ForumV.js';
import { NoticeV }            from '../vw/NoticeV.js';

export class ControlC
{

  constructor()
  {
    this.prefs = null;
    this.rssHintTable = null;
    this.homedir = os.homedir()+'/.feedProxy/';

    this.rssHintTableFile = this.homedir+'feedProxySheet.csv';
    if (!fs.existsSync(this.rssHintTableFile))
    {
      this.rssHintTableFile = new URL('../config/feedProxySheet.csv', import.meta.url);
    }

    this.prefsFile = this.homedir+'prefs.json';
    if (!fs.existsSync(this.prefsFile))
    {
      this.prefsFile = new URL('../config/prefs.json', import.meta.url);
    }
  }

  async init()
  {
    const rawTable = await tools.readFile(this.rssHintTableFile);
    this.rssHintTable = new TsvImp().fromTSV(rawTable);

    this.prefs = JSON.parse(await tools.readFile(this.prefsFile));
  }

  isHTML(pl)
  {
    return (pl.html !== undefined) && pl.mimeType && pl.mimeType.includes('text/html');
  }

  // maximum size of a page we send to the browser
  maxBytes()
  {
    return (this.prefs.outputMaxSize || 256) * 1024;
  }

  // pages made for retro browsers are passed through as they are (no feed, no article view, no stripping),
  // unless they are too big - then they are downcycled like any other page
  isRetroPage(pl)
  {
    return (this.prefs.passthroughRetroPages !== false) && !!(pl.meta && pl.meta.isRetro) &&
           (pl.body !== undefined) && (pl.body.length <= this.maxBytes());
  }

  canDowncycle(pl)
  {
    if (this.isRetroPage(pl)) return false;
    return (pl.meta && pl.meta.isHTML5) || (this.prefs.downcycleEnableForHTML4 == true) ||
           (pl.meta && pl.meta.isRetro); // too big retro page
  }

  /**
   * Render content and make sure the result fits into the retro browser:
   * if it is too big, the content is shortened (at element boundaries) until it fits.
   */
  fit(content, render)
  {
    const max = this.maxBytes();
    let out = render(content);
    let size = Buffer.byteLength(out);
    if (size <= max) return { html: out, shortened: false };

    const note = '<p><small>[...] This page was shortened by feedProxy to fit into the browser\'s memory.</small></p>';
    let target = Math.floor(content.length * (max / size) * 0.9);
    for (let i = 0; (i < 6) && (target > 0); i++)
    {
      out = render(Downcycler.truncate(content, target) + note);
      size = Buffer.byteLength(out);
      if (size <= max) break;
      target = Math.floor(target * 0.7);
    }

    return { html: out, shortened: true };
  }

  async imageProxyC(req, res, pl)
  {
    // GIFs are passed through unchanged (resizing them crashed the Basebox)
    if (pl.response && pl.mimeType && pl.mimeType.startsWith('image/') && (pl.mimeType != 'image/gif'))
    {
      try
      {
        console.log('processing original image', pl.url, pl.mimeType);

        pl.body = Buffer.from(await pl.response.arrayBuffer());
        const bin = await new ImageProcessor(this.prefs).get(pl.body);
        const type = (this.prefs.imagesAsJpeg) ? 'image/jpeg' : 'image/gif';
        tools.sendResponse(res, type, bin);

        return true;
      }
      catch (err)
      {
        console.log('image conversion failed', pl.url, err.message);
      }
    }

    return false;
  }

  // WoltLab forums (e.g. geos-infobase.de): board index, topic lists and posts as simple pages
  async forumC(req, res, pl)
  {
    if (!(this.isHTML(pl) && pl.dom && this.canDowncycle(pl))) return false;

    const doc = pl.dom.window.document;
    if (!WoltlabForum.detect(doc)) return false;

    try
    {
      const forum = new WoltlabForum(pl.finalUrl, doc, this.prefs);
      const kind = forum.kind();
      const view = new ForumV(this.prefs);
      let content = '';

      console.log('processing request as forum ' + kind, pl.url);

      if (kind == 'thread')
      {
        content = view.renderPosts(forum.posts());
      }
      else if (kind == 'board')
      {
        // boards can have sub boards above their topic list
        const subBoards = forum.boards();
        content = (subBoards.length ? view.renderBoards(subBoards, null) + '<hr>' : '') + view.renderThreads(forum.threads());
      }
      else
      {
        // the board index links the forum's RSS feed with the latest topics
        let latest = null;
        const feedUrl = forum.feedUrl();
        if (feedUrl)
        {
          try
          {
            latest = await new FeedReader().get(feedUrl);
          }
          catch (err)
          {
            console.log('forum feed failed', feedUrl, err.message);
          }
        }
        content = view.renderBoards(forum.boards(), latest);
      }

      const page = { title: forum.title(), breadcrumbs: forum.breadcrumbs(), pagination: forum.pagination() };
      const { html, shortened } = this.fit(content, (c) => view.draw(page, c));
      if (shortened) console.log('forum page shortened to fit', pl.url);

      tools.cLog(html);
      tools.sendResponse(res, 'text/html', html);
      return true;
    }
    catch (err)
    {
      console.log('forum processing failed', pl.url, err);
    }

    return false;
  }

  async indexAsFeedC(req, res, pl)
  {
    // pages opened from a feed list (lA) are articles, never feeds
    if (this.isHTML(pl) && this.canDowncycle(pl) && (pl.feedProxy != 'lA'))
    {
      try
      {
        const doc = pl.dom ? pl.dom.window.document : null;
        const sniffer = new FeedSniffer(pl.url, doc, this.rssHintTable);
        let feeds = [];

        if (pl.url == pl.tld)
        {
          feeds = await sniffer.get();
        }
        else
        {
          // check the requested URL and the one after redirects (e.g. /inland/ -> /inland or vice versa)
          let sectionFeed = sniffer.sectionFeed();
          if (!sectionFeed && pl.finalUrl && (new URL(pl.finalUrl).host == new URL(pl.url).host))
          {
            sectionFeed = new FeedSniffer(pl.finalUrl, doc, this.rssHintTable).sectionFeed();
          }
          if (sectionFeed) feeds = [sectionFeed];
        }

        if (feeds.length > 0)
        {
          console.log('feeds found', pl.url, feeds);

          const feed = await new FeedReader().get(feeds[0]);
          // a feed with hardly any usable entries (e.g. a site index feed) is worse than the page itself
          const minEntries = (this.prefs.feedMinEntries !== undefined) ? this.prefs.feedMinEntries : 3;
          const usable = feed.entries.filter(e => e.title && e.link).length;
          if ((usable == 0) || (usable < minEntries))
          {
            console.log('feed has only ' + usable + ' usable entries, using the page instead', feeds[0]);
            return false;
          }

          console.log('processing page as feed', pl.url);
          tools.cLog(feed);

          if (!feed.title && pl.meta && pl.meta.title) feed.title = pl.meta.title;
          const html = new FeedV(this.prefs).draw(feed);
          tools.cLog(html);

          tools.sendResponse(res, 'text/html', html);

          return true;
        }
      }
      catch(err)
      {
        console.log('no usable feed', pl.url, err.message);
      }
    }

    return false;
  }

  // pages that redirect to a cookie consent page: we can't (and don't) consent for the user,
  // so show what the site's own feed tells about the article, instead of an unusable consent dialog
  async consentWallC(req, res, pl)
  {
    if (!pl.consentWall || !pl.mimeType || !pl.mimeType.includes('text/html')) return false;

    try
    {
      console.log('processing request as consent wall notice', pl.url, '->', pl.finalUrl);

      let entry = null;
      try
      {
        const feeds = await new FeedSniffer(pl.tld, null, this.rssHintTable).get();
        if (feeds.length)
        {
          const feed = await new FeedReader().get(feeds[0]);
          entry = FeedReader.findEntry(feed, pl.url);
        }
      }
      catch (err)
      {
        tools.cLog('no feed for consent wall notice', pl.url, err.message);
      }

      const html = new NoticeV(this.prefs).drawConsentWall(pl.url, pl.tld, entry);
      tools.sendResponse(res, 'text/html', html);
      return true;
    }
    catch (err)
    {
      console.log(err);
    }

    return false;
  }

  async readerableC(req, res, pl)
  {
    if (this.isHTML(pl) && pl.dom &&
        ((pl.feedProxy == 'lA') || (this.prefs.downcycleDetectReaderable == true)))
    {
      try
      {
        const ds = new Downcycler(pl.finalUrl, pl.dom.window.document, this.prefs);

        // the home page is an index, not an article: the stripped page keeps its navigation
        const isHome = (pl.url == pl.tld);
        if (((pl.feedProxy == 'lA') || (!isHome && ds.isArticle())) && this.canDowncycle(pl))
        {
          console.log('processing request as downcycled article', pl.url);

          pl.articleTried = true;
          const pageObj = ds.getArticle((pl.meta) ? pl.meta.image : '');
          const { html, shortened } = this.fitArticle(pageObj);
          if (shortened) console.log('article shortened to fit', pl.url);

          tools.cLog(html);
          tools.sendResponse(res, 'text/html', html);

          return true;
        }
      }
      catch (err)
      {
        console.log(err);
      }
    }

    return false;
  }

  fitArticle(pageObj)
  {
    const view = new ArticleV(this.prefs);
    return this.fit(pageObj.content || '', (c) => view.draw({ ...pageObj, content: c }));
  }

  async strippedC(req, res, pl)
  {
    if (this.isHTML(pl) && pl.dom && this.canDowncycle(pl))
    {
      try
      {
        console.log('processing request as downcycled page', pl.url);

        const ds = new Downcycler(pl.finalUrl, pl.dom.window.document, this.prefs);
        const view = new StrippedV(this.prefs);
        const stripped = ds.getStrippedPage();
        let html = view.draw(stripped);

        if (Buffer.byteLength(html) > this.maxBytes())
        {
          html = null;

          // too big: the article view is the better choice, if there is an article at all
          // (readability on non-article pages is slow and gives junk, so check first)
          if (!pl.articleTried && (pl.url != pl.tld) && ds.isArticle())
          {
            try
            {
              const pageObj = ds.getArticle((pl.meta) ? pl.meta.image : '');
              const art = this.fitArticle(pageObj);
              if (!art.shortened)
              {
                console.log('stripped page too big, using article view', pl.url);
                html = art.html;
              }
            }
            catch (err)
            {
              tools.cLog('no article found', pl.url, err.message);
            }
          }

          if (html === null)
          {
            console.log('stripped page too big, shortening it', pl.url);
            html = this.fit(stripped, (c) => view.draw(c)).html;
          }
        }

        tools.cLog(html);
        tools.sendResponse(res, 'text/html', html);

        return true;
      }
      catch (err)
      {
        console.log(err);
      }
    }

    return false;
  }

  async passthroughC(req, res, pl)
  {
    if (!pl.response) return false;

    try
    {
      console.log('processing request as passthrough', pl.url, pl.mimeType);

      const type = pl.mimeType || 'application/octet-stream';

      // retro page: keep the original bytes (and charset), only make links reachable for http-only browsers.
      // latin1 maps bytes 1:1 and the replacement is pure ASCII, so this is safe for UTF-8 and ISO-8859-x alike
      if (pl.body && this.isRetroPage(pl))
      {
        console.log('passing through retro page', pl.url);
        const body = Buffer.from(pl.body.toString('latin1').replace(/https:\/\//gi, 'http://'), 'latin1');
        tools.sendResponse(res, type, body, pl.status);
        return true;
      }

      // body already read (HTML, failed image conversion)
      if (pl.body)
      {
        tools.sendResponse(res, type, pl.body, pl.status);
        return true;
      }

      // small files like GIFs: buffer, so we can send a correct Content-Length
      if (type.startsWith('image/'))
      {
        const buf = Buffer.from(await pl.response.arrayBuffer());
        tools.sendResponse(res, type, buf, pl.status);
        return true;
      }

      // big downloads: stream. fetch() decompresses, so the upstream length is only
      // valid if there was no content encoding
      const headers = { 'Content-Type': type };
      const len = pl.response.headers.get('content-length');
      if (len && !pl.response.headers.get('content-encoding'))
      {
        headers['Content-Length'] = len;
      }
      res.writeHead(pl.status || 200, headers);
      if (!pl.response.body)
      {
        res.end();
        return true;
      }
      const stream = Readable.fromWeb(pl.response.body);
      stream.pipe(res);
      stream.on('error', (err) =>
      {
        console.log('passthrough stream failed', pl.url, err.message);
        res.destroy(err);
      });

      return true;
    }
    catch (err)
    {
      console.log(err);
    }

    return false;
  }

  emptyC(req, res, pl)
  {
    try
    {
      console.log('processing as empty', pl.url, pl.mimeType);
      tools.sendResponse(res, 'text/html', '');

      return true;
    }
    catch (err)
    {
      console.log(err);
    }

    return false;
  }
}
