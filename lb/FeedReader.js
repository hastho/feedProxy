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
    const xml = tools.decodeText(buf, res.headers.get('content-type'));

    const feed = await feedExtractor.extractFromXml(xml);
    if (!feed || !Array.isArray(feed.entries))
    {
      throw new Error('could not parse feed ' + url);
    }

    return feed;
  }
}
