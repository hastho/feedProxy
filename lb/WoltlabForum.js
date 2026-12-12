import { JSDOM }              from 'jsdom';

import * as tools             from '../lb/Tools.js';
import { Downcycler }         from '../lb/Downcycler.js';

/**
 * Reads WoltLab Suite (WBB) forum pages - board index, board (topic list) and topic (posts) -
 * into plain data, so they can be rendered as simple HTML for retro browsers.
 * WoltLab pages need JavaScript for pagination, dates etc. and are far too heavy otherwise.
 */
export class WoltlabForum
{
  constructor(url, doc, prefs)
  {
    this.url = url;
    this.doc = doc;
    this.prefs = prefs;
  }

  static detect(doc)
  {
    return !!(doc && doc.querySelector('.wbbPost, .wbbThreadList, .wbbBoardNodeList'));
  }

  // topic list of the page itself - not the "latest topics" boxes many forums show around the content
  mainThreadList()
  {
    return Array.from(this.doc.querySelectorAll('.wbbThreadList')).find(el => !el.closest('.box, .boxContainer')) || null;
  }

  kind()
  {
    if (this.doc.querySelector('.wbbPost')) return 'thread';
    if (this.mainThreadList()) return 'board';
    if (this.doc.querySelector('.wbbBoardNodeList')) return 'index';
    return null;
  }

  text(el)
  {
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  href(el)
  {
    return el ? tools.absoluteUrl(el.getAttribute('href'), this.url) : '';
  }

  title()
  {
    return this.text(this.doc.querySelector('h1.contentTitle, .contentHeaderTitle h1, h1'));
  }

  breadcrumbs()
  {
    const seen = new Set();
    const result = [];
    this.doc.querySelectorAll('.breadcrumbs a').forEach((a) =>
    {
      const url = this.href(a);
      const title = this.text(a);
      if (url && title && !seen.has(url))
      {
        seen.add(url);
        result.push({ title, url });
      }
    });
    return result;
  }

  // <woltlab-core-pagination page="2" count="76" url="..."> is rendered by JavaScript only
  pagination()
  {
    const el = this.doc.querySelector('woltlab-core-pagination');
    if (!el) return null;

    const page = parseInt(el.getAttribute('page'), 10) || 1;
    const count = parseInt(el.getAttribute('count'), 10) || 1;
    const base = tools.absoluteUrl(el.getAttribute('url'), this.url);
    if (count < 2 || !base) return null;

    return { page, count, urlFor: (n) => (n > 1) ? base + (base.includes('?') ? '&' : '?') + 'pageNo=' + n : base };
  }

  feedUrl()
  {
    const link = this.doc.querySelector('link[rel="alternate"][type="application/rss+xml"]');
    return this.href(link);
  }

  // boards in page order, categories (board containers) as { isCategory: true }
  boards()
  {
    return Array.from(this.doc.querySelectorAll('.wbbBoardNodeContainer, .wbbBoardNode')).map((node) =>
    {
      if (node.classList.contains('wbbBoardNodeContainer'))
      {
        const link = node.querySelector('.wbbBoardNodeContainer__link');
        return { isCategory: true, title: this.text(link), url: this.href(link) };
      }

      const link = node.querySelector('.wbbBoardNode__link');
      const depth = /wbbBoardNode--depth(\d+)/.exec(node.className);
      return {
        title: this.text(link),
        url: this.href(link),
        description: this.text(node.querySelector('.wbbBoardNode__description')),
        stats: this.text(node.querySelector('.wbbBoardNode__stats')),
        depth: depth ? parseInt(depth[1], 10) : 1
      };
    }).filter(b => b.title && b.url);
  }

  threads()
  {
    const list = this.mainThreadList();
    if (!list) return [];

    return Array.from(list.querySelectorAll('.wbbThread')).map((row) =>
    {
      const link = row.querySelector('.wbbTopicLink');
      const stats = row.querySelector('.columnStats');
      const firstStat = stats ? stats.querySelector('dd') : null;
      return {
        title: this.text(link),
        url: this.href(link),
        author: this.text(row.querySelector('.messageGroupAuthor')),
        replies: firstStat ? this.text(firstStat) : '',
        lastPost: this.text(row.querySelector('.columnLastPost'))
      };
    }).filter(t => t.title && t.url);
  }

  posts()
  {
    let posts = Array.from(this.doc.querySelectorAll('.wbbPost'));

    // adverts are inserted as fake posts ("Anzeige") without a post id
    if (posts.some(p => p.hasAttribute('data-object-id')))
    {
      posts = posts.filter(p => p.hasAttribute('data-object-id'));
    }

    return posts.map((post) =>
    {
      const textEl = post.querySelector('.messageText');
      const author = post.querySelector('.messageAuthor .username') || post.querySelector('.messageAuthor a.userLink') ||
                     post.querySelector('.messageAuthor');
      const date = post.querySelector('.messagePublicationTime');

      const attachments = Array.from(post.querySelectorAll('.attachmentThumbnail')).map((att) =>
      {
        const a = att.querySelector('a');
        const img = att.querySelector('img');
        return { url: this.href(a), thumb: img ? tools.absoluteUrl(img.getAttribute('src'), this.url) : '' };
      }).filter(a => a.url);

      return {
        author: this.text(author),
        date: this.text(date),
        html: textEl ? this.cleanMessage(textEl.innerHTML) : '',
        attachments
      };
    });
  }

  // turn WoltLab message markup into simple HTML
  cleanMessage(html)
  {
    const doc = new JSDOM('<!DOCTYPE html><html><body>' + html + '</body></html>', { url: this.url }).window.document;
    const replaceWith = (el, node) => el.parentNode.replaceChild(node, el);

    doc.querySelectorAll('script, noscript, fa-icon, .quoteBoxIcon, .codeBoxHeader, .lineAnchor').forEach(el => el.remove());

    // smilies cost a request each and are tiny: use their text form
    doc.querySelectorAll('img.smiley').forEach(img => replaceWith(img, doc.createTextNode(img.getAttribute('alt') || '')));

    // dates and other custom elements only render with JavaScript
    doc.querySelectorAll('woltlab-core-date-time').forEach(el => replaceWith(el, doc.createTextNode(el.textContent)));

    doc.querySelectorAll('.quoteBoxTitle').forEach((el) =>
    {
      const p = doc.createElement('p');
      const i = doc.createElement('i');
      i.textContent = this.text(el);
      p.appendChild(i);
      replaceWith(el, p);
    });

    doc.querySelectorAll('.codeBox').forEach((box) =>
    {
      const lines = box.querySelectorAll('.codeBoxLine');
      const pre = doc.createElement('pre');
      pre.textContent = lines.length
        ? Array.from(lines).map(l => l.textContent.replace(/\s+$/, '')).join('\n')
        : box.textContent.trim();
      replaceWith(box, pre);
    });

    new Downcycler(this.url, doc, this.prefs).clean(doc);
    return doc.body.innerHTML.trim();
  }
}
