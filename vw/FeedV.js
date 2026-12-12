import { BaseV }          from './BaseV.js';

export class FeedV extends BaseV
{
  /**
   * Articles
   * _________________________________________________________________
   */
  draw(articles)
  {
    let erg = '';
    const entries = (articles.entries || []).slice(0, this.prefs.feedListLength || 15);

    erg += this.openPage();
    erg += '<h1>'+this.escapeHtml(articles.title || 'Feed')+'</h1>';
    erg += '<p>'+this.HTML2Text(articles.description)+'</p>';
    erg += '<hr>';

    for (const article of entries)
    {
      const title = this.escapeHtml(article.title || article.link || 'Untitled');

      erg += '<p>';
      if (article.link)
      {
        const url = this.setUrlFeedProxyParam(article.link, 'lA');
        erg += '<a href="'+this.escapeHtml(url)+'">'+title+'</a>';
      }
      else
      {
        erg += '<strong>'+title+'</strong>';
      }
      erg += '</p>';
      erg += '<p>';

      if (article.description)
      {
        erg += this.HTML2Text(article.description);
      }

      erg += (article.published) ? '&nbsp;<small>('+this.escapeHtml(this.formatDate(article.published))+')</small>' : '';
      erg += '</p>';
      erg += '<br>';
    }

    erg += '<hr>';
    erg += '<small>'+this.escapeHtml(articles.link)+'</small>';
    erg += this.closePage();

    return this.prepareHTML(erg);
  }

}
