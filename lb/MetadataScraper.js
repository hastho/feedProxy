import * as tools             from '../lb/Tools.js';

export class MetadataScraper
{

  constructor(url, doc, prefs)
  {
    this.url = url;
    this.prefs = prefs;
    this.doc = doc;
  }

  get()
  {
    const doc = this.doc;
    return {
      title: this.extractTitle(doc),
      description: this.extractDescription(doc),
      image: this.extractImage(doc, this.url),
      isHTML5: this.isHTML5(doc),
      isRetro: this.isRetro(doc)
    };
  }

  isHTML5(doc)
  {
    if (doc.doctype != null)
    {
      return (doc.doctype.publicId == '');
    }
    return true;
  }

  // page declares a doctype retro browsers understand (HTML 2.0, 3.2, 4.0x - but not XHTML)
  isRetro(doc)
  {
    const publicId = (doc.doctype && doc.doctype.publicId) ? doc.doctype.publicId.toUpperCase() : '';
    const retroDoctypes = (this.prefs && this.prefs.retroDoctypes) || ['HTML 2.0', 'HTML 3.2', 'HTML 4.0', 'IETF//DTD HTML'];
    return (publicId !== '') && retroDoctypes.some(dt => publicId.includes(dt.toUpperCase()));
  }

  // first non-empty value of the given [selector, attribute] pairs ('text' = textContent)
  firstOf(doc, candidates)
  {
    for (const [selector, attr] of candidates)
    {
      const node = doc.querySelector(selector);
      if (node)
      {
        const val = (attr === 'text') ? node.textContent : node.getAttribute(attr);
        if (val && val.trim() !== '') return val.trim();
      }
    }
    return '';
  }

  extractTitle(doc)
  {
    return this.firstOf(doc, [
      ['meta[property="og:title"]', 'content'],
      ['meta[name="twitter:title"]', 'content'],
      ['meta[property="twitter:title"]', 'content'],
      ['head title', 'text']
    ]);
  }

  extractDescription(doc)
  {
    return this.firstOf(doc, [
      ['meta[property="og:description"]', 'content'],
      ['meta[name="twitter:description"]', 'content'],
      ['meta[property="twitter:description"]', 'content'],
      ['meta[name="description"]', 'content']
    ]);
  }

  extractImage(doc, url)
  {
    const result = this.firstOf(doc, [
      ['meta[property="og:image"]', 'content'],
      ['meta[name="twitter:image"]', 'content'],
      ['meta[property="twitter:image"]', 'content'],
      ['link[rel="apple-touch-icon"]', 'href']
    ]);

    return tools.absoluteUrl(result, url);
  }
}
