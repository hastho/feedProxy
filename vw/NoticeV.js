import { BaseV }          from './BaseV.js';

export class NoticeV extends BaseV
{
  /**
   * Article behind a consent (or pay) wall
   * @param entry  the article's feed entry, if found: { title, description, published }
   */
  drawConsentWall(url, homeUrl, entry)
  {
    const host = new URL(url).hostname.replace(/^www\./i, '');
    let erg = '';

    erg += this.openPage();
    erg += '<h1>' + this.escapeHtml((entry && entry.title) ? entry.title : host) + '</h1>';

    if (entry && entry.description)
    {
      erg += '<p>' + this.HTML2Text(entry.description) + '</p>';
    }
    if (entry && entry.published)
    {
      erg += '<p><small>' + this.escapeHtml(this.formatDate(entry.published)) + '</small></p>';
    }

    erg += '<hr>';
    erg += '<p><b>This article is behind a consent wall.</b> ' + this.escapeHtml(host) +
           ' only shows its articles after you agree to advertising and tracking cookies, or with a subscription. ' +
           'feedProxy does not give this consent on your behalf' +
           ((entry) ? ', so only the summary from the site\'s news feed is shown.' : '.') + '</p>';
    erg += '<ul><li><a href="' + this.escapeHtml(homeUrl) + '">Back to the ' + this.escapeHtml(host) + ' headlines</a></li></ul>';
    erg += this.closePage();

    return this.prepareHTML(erg);
  }
}
