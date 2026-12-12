import { BaseV }          from './BaseV.js';

export class ForumV extends BaseV
{
  /**
   * @param page     { title, breadcrumbs, pagination }
   * @param content  the already rendered main part (see renderBoards/renderThreads/renderPosts)
   */
  draw(page, content)
  {
    let erg = '';
    erg += this.openPage();

    if (page.breadcrumbs && page.breadcrumbs.length)
    {
      erg += '<small>' + page.breadcrumbs.map(b => '<a href="' + this.escapeHtml(b.url) + '">' + this.escapeHtml(b.title) + '</a>').join(' &gt; ') + '</small>';
    }

    erg += '<h1>' + this.escapeHtml(page.title || 'Forum') + '</h1>';
    erg += this.renderPagination(page.pagination);
    erg += content;
    erg += this.renderPagination(page.pagination);
    erg += this.closePage();

    return this.prepareHTML(erg);
  }

  renderPagination(pag)
  {
    if (!pag) return '';

    const pages = new Set([1, pag.count]);
    for (let n = pag.page - 2; n <= pag.page + 2; n++)
    {
      if (n >= 1 && n <= pag.count) pages.add(n);
    }

    const sorted = [...pages].sort((a, b) => a - b);
    const parts = [];
    if (pag.page > 1) parts.push('<a href="' + this.escapeHtml(pag.urlFor(pag.page - 1)) + '">&lt;&lt;</a>');

    let last = 0;
    for (const n of sorted)
    {
      if (n - last > 1) parts.push('...');
      parts.push((n == pag.page) ? '<b>' + n + '</b>' : '<a href="' + this.escapeHtml(pag.urlFor(n)) + '">' + n + '</a>');
      last = n;
    }

    if (pag.page < pag.count) parts.push('<a href="' + this.escapeHtml(pag.urlFor(pag.page + 1)) + '">&gt;&gt;</a>');

    return '<p>Seite ' + parts.join(' ') + '</p>';
  }

  renderBoards(boards, latest)
  {
    let erg = '';
    for (const b of boards)
    {
      if (b.isCategory)
      {
        erg += '<h3><a href="' + this.escapeHtml(b.url) + '">' + this.escapeHtml(b.title) + '</a></h3>';
        continue;
      }

      const indent = (b.depth > 1) ? '&nbsp;&nbsp;&nbsp;&nbsp;'.repeat(b.depth - 1) : '';
      erg += '<p>' + indent + '<b><a href="' + this.escapeHtml(b.url) + '">' + this.escapeHtml(b.title) + '</a></b>';
      erg += (b.description) ? '<br>' + indent + this.escapeHtml(b.description) : '';
      erg += (b.stats) ? '<br>' + indent + '<small>' + this.escapeHtml(b.stats) + '</small>' : '';
      erg += '</p>';
    }

    if (latest && latest.entries && latest.entries.length)
    {
      erg += '<hr><h3>' + this.escapeHtml(latest.title || 'Neueste Themen') + '</h3><ul>';
      for (const e of latest.entries.slice(0, this.prefs.feedListLength || 15))
      {
        erg += '<li><a href="' + this.escapeHtml(e.link) + '">' + this.escapeHtml(e.title) + '</a></li>';
      }
      erg += '</ul>';
    }

    return erg;
  }

  renderThreads(threads)
  {
    let erg = '';
    for (const t of threads)
    {
      erg += '<p><b><a href="' + this.escapeHtml(t.url) + '">' + this.escapeHtml(t.title) + '</a></b><br><small>';
      const info = [];
      if (t.author) info.push(this.escapeHtml(t.author));
      if (t.replies) info.push(this.escapeHtml(t.replies) + ' Antworten');
      if (t.lastPost) info.push('letzter Beitrag: ' + this.escapeHtml(t.lastPost));
      erg += info.join(' - ') + '</small></p>';
    }
    return erg;
  }

  renderPosts(posts)
  {
    let erg = '';
    for (const p of posts)
    {
      erg += '<hr><p><b>' + this.escapeHtml(p.author || '?') + '</b>' + ((p.date) ? ' <small>' + this.escapeHtml(p.date) + '</small>' : '') + '</p>';
      erg += p.html;

      if (p.attachments.length)
      {
        erg += '<p>';
        for (const a of p.attachments)
        {
          const label = (a.thumb) ? '<img src="' + this.escapeHtml(a.thumb) + '" border="0">' : 'Anhang';
          erg += '<a href="' + this.escapeHtml(a.url) + '">' + label + '</a> ';
        }
        erg += '</p>';
      }
    }
    return erg;
  }
}
