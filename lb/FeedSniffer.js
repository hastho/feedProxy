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
  checkHintTable(url)
  {
    tools.cLog('checking the hint table for', url);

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
        : target.startsWith(entry);

      if (match)
      {
        this.feeds.push(elem.feedUrl);
        break;
      }
    }
  }

}
