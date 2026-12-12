import { BaseV }                           from '../vw/BaseV.js';

export class ArticleV extends BaseV
{
  draw(artObj)
  {
    let html = '';
    html = this.renderReadable(artObj);
    html = this.prepareHTML(html);
    return html;
  }

  renderReadable(artObj)
  {
    let html = '';
    html += this.openPage();
    html += '<h1>'+this.escapeHtml(artObj.title)+'</h1>';
    html += (artObj.image) ? '<img src="'+this.escapeHtml(artObj.image)+'"><br>' : '';
    html += (artObj.excerpt) ? '<p>'+this.escapeHtml(artObj.excerpt)+'</p>' : '';
    html += (artObj.byline) ? '<p><em>'+this.escapeHtml(artObj.byline)+'</em></p>' : '';
    html += '<hr>';
    html += (artObj.content) ? artObj.content : '';
    html += this.closePage();

    return html;
  }

}
