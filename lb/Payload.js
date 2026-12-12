import { JSDOM }              from 'jsdom';

import * as tools             from '../lb/Tools.js';
import { MetadataScraper }    from '../lb/MetadataScraper.js';

export class Payload
{
  constructor(prefs)
  {
    this.prefs = prefs;
  }

  /**
   * Fetch the requested URL exactly once. Depending on the mime type
   * the body is read (HTML, images) or left as a stream for passthrough.
   */
  async get(request)
  {
    const result = {};

    result.url = tools.reworkURL(request.url);
    result.tld = tools.tldFromUrl(result.url);
    result.feedProxy = new URL(result.url).searchParams.get('feedProxy');

    try
    {
      const init = await tools.initFromRequest(request);
      const response = await tools.rFetchUrl(result.url, init);

      result.response = response;
      result.status = response.status;
      result.finalUrl = response.url || result.url; // after redirects
      result.consentWall = tools.isConsentRedirect(result.url, result.finalUrl);
      result.mimeType = (response.headers.get('content-type') || '').toLowerCase();

      if (result.mimeType.includes('text/html'))
      {
        result.body = Buffer.from(await response.arrayBuffer());
        result.html = tools.decodeText(result.body, result.mimeType);
        result.size = Math.floor(result.html.length / 1024);

        // parse once, share the (read only) DOM between metadata, feed sniffing and article detection
        result.dom = new JSDOM(result.html, { url: result.finalUrl });
        result.meta = new MetadataScraper(result.finalUrl, result.dom.window.document, this.prefs).get();
      }
    }
    catch (e)
    {
      console.log('loading failed', result.url, e.message);
    }

    return result;
  }

  static release(pl)
  {
    if (pl && pl.dom)
    {
      pl.dom.window.close();
      pl.dom = null;
    }
  }
}
