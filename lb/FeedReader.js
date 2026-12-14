import * as tools             from '../lb/Tools.js';
import * as feedExtractor     from '@extractus/feed-extractor';

export class FeedReader
{
  async get(url)
  {
    const res = await tools.rFetchUrl(url);
    if (!res.ok)
    {
      throw new Error('feed request failed with status ' + res.status + ' for ' + url);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    const xml = FeedReader.stripStyleBlocks(tools.decodeText(buf, res.headers.get('content-type')));

    // the extractor normalises links, which breaks URLs that keep a path in the query string
    // (WoltLab: index.php?thread/123-title/ becomes index.php?thread%2F123-title%2F=), so keep the original
    const feed = await feedExtractor.extractFromXml(xml, {
      getExtraEntryFields: (raw) => ({ rawLink: (typeof raw.link === 'string') ? raw.link.trim() : '' })
    });
    for (const entry of (feed && feed.entries) || [])
    {
      if (entry.rawLink && /^https?:\/\//i.test(entry.rawLink)) entry.link = entry.rawLink;
      delete entry.rawLink;
    }
    if (!feed || !Array.isArray(feed.entries))
    {
      throw new Error('could not parse feed ' + url);
    }

    return feed;
  }

  // style and script blocks inside entry HTML, raw (CDATA) or entity-escaped, go with their content:
  // the extractor strips only the tags, so their CSS would end up in the summaries (Wikipedia)
  static stripStyleBlocks(xml)
  {
    return xml
      .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/&lt;(style|script)\b[\s\S]*?&lt;\/\1\s*&gt;/gi, '');
  }

  // the feed entry linking to url (same host and path, query and protocol ignored)
  static findEntry(feed, url)
  {
    const key = (u) =>
    {
      try
      {
        const p = new URL(u);
        return p.host.replace(/^www\./i, '').toLowerCase() + p.pathname.replace(/\/+$/, '');
      }
      catch (err)
      {
        return null;
      }
    };
    const wanted = key(url);
    return (feed.entries || []).find(e => wanted && key(e.link) === wanted) || null;
  }
}
