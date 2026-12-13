import * as tools             from '../lb/Tools.js';

export class FeedSniffer
{
  constructor(url, doc, rssHintTable)
  {
    this.url = url;
    this.doc = doc;

    // our RSS hints
    this.rssHintTable = rssHintTable || [];

    // candidates & more
    this.types = ['application/rss+xml', 'application/atom+xml', 'application/xml'];
    this.usualSuspects = ['/feed.xml', '/rss.xml', '/feed', '/rss', '/atom.xml', '/.rss', '/rssfeed.rdf'];

    // the return value
    this.feeds = [];
  }

  async get()
  {
    this.checkHintTable(this.url);

    if (this.feeds.length == 0)
    {
      this.checkTheDom(this.url, this.doc);

      if (this.feeds.length == 0)
      {
        await this.checkSuspects(this.url);
      }
    }

    // remove duplicates
    return [...new Set(this.feeds)];
  }

  checkTheDom(url, doc)
  {
    tools.cLog('checking the DOM of', url);
    if (!doc) return;

    const nodes = doc.querySelectorAll('link[type]');
    nodes.forEach((node) =>
    {
      const type = (node.getAttribute('type') || '').toLowerCase().trim();
      if (this.types.includes(type))
      {
        const feedURL = tools.absoluteUrl(node.getAttribute('href'), url);
        if (feedURL) this.feeds.push(feedURL);
      }
    });
  }

  async checkSuspects(url)
  {
    tools.cLog('checking the usual suspects for', url);

    const tld = tools.tldFromUrl(url);
    const results = await Promise.all(this.usualSuspects.map(s => tools.isRss(tld + s)));
    results.forEach((ok, i) =>
    {
      if (ok) this.feeds.push(tld + this.usualSuspects[i]);
    });
  }

  // entries are matched by host name (sub domains included), entries with a path by prefix
  findHint(url)
  {
    const strip = (u) => u.trim().replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '').toLowerCase();
    const target = strip(url);
    const targetHost = target.split(/[/?#]/)[0];

    for (const elem of this.rssHintTable)
    {
      if (!elem.url || !elem.feedUrl) continue;

      const entry = strip(elem.url);
      const isHostOnly = !/[/?#]/.test(entry);
      const match = isHostOnly
        ? (targetHost === entry || targetHost.endsWith('.' + entry))
        : (target === entry || /^[/?#]/.test(target.slice(entry.length)) && target.startsWith(entry));

      if (match) return elem;
    }
    return null;
  }

  // "{path}" in a feed URL is replaced by the path of the requested page, without trailing slash
  // (empty on the home page), e.g. https://www.tagesschau.de{path}/index~rss2.xml
  static expandFeedUrl(feedUrl, url)
  {
    if (!feedUrl.includes('{path}')) return feedUrl;
    const path = new URL(url).pathname.replace(/\/+$/, '');
    return feedUrl.split('{path}').join(path);
  }

  // section pages are paths without a file name, like /inland or /inland/ - not articles like /inland/x-100.html
  static isSectionUrl(url)
  {
    const u = new URL(url);
    const lastSegment = u.pathname.replace(/\/+$/, '').split('/').pop();
    return !u.search && !lastSegment.includes('.');
  }

  checkHintTable(url)
  {
    tools.cLog('checking the hint table for', url);

    const elem = this.findHint(url);
    if (elem)
    {
      this.feeds.push(FeedSniffer.expandFeedUrl(elem.feedUrl, url));
    }
  }

  // feed for a section page (not the home page): from hint table entries with "{path}",
  // or from entries with a path and a fixed feed URL, for exactly that page (not the articles below it)
  sectionFeed()
  {
    if (!FeedSniffer.isSectionUrl(this.url)) return null;

    const elem = this.findHint(this.url);
    if (!elem) return null;

    if (elem.feedUrl.includes('{path}'))
    {
      return FeedSniffer.expandFeedUrl(elem.feedUrl, this.url);
    }

    const strip = (u) => u.trim().replace(/^[a-z]+:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase();
    const entry = strip(elem.url);
    if (/[/?#]/.test(entry) && strip(this.url) === entry)
    {
      return elem.feedUrl;
    }
    return null;
  }

}
