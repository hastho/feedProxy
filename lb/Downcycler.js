import { JSDOM }                                 from 'jsdom';
import { isProbablyReaderable as isReaderable } from '@mozilla/readability';
import { Readability as articleExtractor }      from '@mozilla/readability';
import normalizeWhitespace                      from 'normalize-html-whitespace';

// attributes lazy loading scripts use to hold the real image URL
const lazySrcAttrs = ['data-src', 'data-lazy-src', 'data-original', 'data-srcset', 'data-lazy'];

export class Downcycler
{
  /**
   * @param url   base url of the page
   * @param doc   an already parsed jsdom document (shared, see Payload) or a HTML string
   */
  constructor(url, doc, prefs)
  {
    this.url = url;
    this.doc = (typeof doc === 'string') ? new JSDOM(doc, {url: url}).window.document : doc;
    this.prefs = prefs;
  }

  isArticle()
  {
    return isReaderable(this.doc);
  }

  getArticle()
  {
    // Readability modifies the document, so work on a clone
    const reader = new articleExtractor(this.doc.cloneNode(true));
    const pageObj = reader.parse();
    if (!pageObj || !pageObj.content)
    {
      throw new Error('Readability could not extract an article from ' + this.url);
    }

    const frag = new JSDOM(pageObj.content, {url: this.url}).window.document;
    this.clean(frag);
    pageObj.content = normalizeWhitespace(frag.body.innerHTML);

    return pageObj;
  }

  getStrippedPage()
  {
    // work on a clone, the article view might still be needed if the result is too big
    const doc = this.doc.cloneNode(true);
    this.clean(doc);
    return normalizeWhitespace(doc.body ? doc.body.innerHTML : '');
  }

  /**
   * Cut a HTML fragment to about maxChars characters, without breaking tags:
   * the cut happens before the last incomplete tag and the parser closes all open elements.
   */
  static truncate(html, maxChars)
  {
    if (html.length <= maxChars) return html;

    let cut = html.slice(0, maxChars);
    const lastOpen = cut.lastIndexOf('<');
    if (lastOpen > cut.lastIndexOf('>')) cut = cut.slice(0, lastOpen);

    const doc = new JSDOM('<!DOCTYPE html><html><body>' + cut + '</body></html>').window.document;
    return doc.body.innerHTML;
  }

  clean(doc)
  {
    this.removeClutter(doc);
    this.unwrapPictures(doc);
    this.fixLazyImages(doc);
    this.removeTags(doc);
    this.removeAttrs(doc);
    this.boxImages(doc);
  }

  // site chrome that only works with JavaScript or is just noise in a retro browser:
  // menu web components (e.g. heise's <a-menu>), ARIA menus/dialogs and SVG icons (one request each)
  removeClutter(doc)
  {
    doc.querySelectorAll('[role="navigation"], [role="menu"], [role="menubar"], [role="dialog"]').forEach(el => el.remove());

    doc.querySelectorAll('*').forEach((el) =>
    {
      const tag = el.tagName.toLowerCase();
      if (tag.includes('-') && /menu|nav/.test(tag) && el.isConnected) el.remove();
    });

    doc.querySelectorAll('img').forEach((img) =>
    {
      const src = (img.getAttribute('src') || '').split(/[?#]/)[0];
      if (/\.svg$/i.test(src)) img.remove();
    });
  }

  // <picture> is removed by default - keep its fallback <img> though
  unwrapPictures(doc)
  {
    doc.querySelectorAll('picture').forEach((pic) =>
    {
      const img = pic.querySelector('img');
      if (img) pic.parentNode.insertBefore(img, pic);
      pic.remove();
    });
  }

  // promote lazy loading sources and drop inline data: images retro browsers can't show
  fixLazyImages(doc)
  {
    doc.querySelectorAll('img').forEach((img) =>
    {
      const src = (img.getAttribute('src') || '').trim();
      if (!src || src.startsWith('data:'))
      {
        for (const attr of lazySrcAttrs)
        {
          const val = (img.getAttribute(attr) || '').trim().split(/[\s,]+/)[0];
          if (val && !val.startsWith('data:'))
          {
            img.setAttribute('src', val);
            break;
          }
        }
      }

      const finalSrc = (img.getAttribute('src') || '').trim();
      if (!finalSrc || finalSrc.startsWith('data:'))
      {
        img.remove();
      }
      else
      {
        img.removeAttribute('srcset');
        img.removeAttribute('sizes');
        img.removeAttribute('loading');
      }
    });
  }

  removeTags(doc)
  {
    const tags = this.prefs.downcycleTags || [];
    tags.forEach((tag) =>
    {
      doc.querySelectorAll(tag).forEach((tagFound) => tagFound.remove());
    });
  }

  removeAttrs(doc)
  {
    const attrs = this.prefs.downcycleAttrs || [];
    const dynAttrs = this.prefs.downcycleDynAttrs || [];

    doc.querySelectorAll('*').forEach((el) =>
    {
      for (const { name } of Array.from(el.attributes))
      {
        if (attrs.includes(name) || dynAttrs.some(prefix => name.startsWith(prefix)))
        {
          el.removeAttribute(name);
        }
      }
    });
  }

  // images will be resized to prefs.imagesSize by the proxy, keep the markup in line with that
  boxImages(doc)
  {
    const max = this.prefs.imagesSize || 512;

    doc.querySelectorAll('img').forEach((img) =>
    {
      const wAttr = img.getAttribute('width');
      if (wAttr !== null)
      {
        const w = parseInt(wAttr, 10);
        if (isNaN(w) || String(w) !== wAttr.trim())
        {
          img.removeAttribute('width'); // percentages etc.
        }
        else if (w > max)
        {
          img.setAttribute('width', max);
        }
        img.removeAttribute('height');
      }
    });
  }

}
