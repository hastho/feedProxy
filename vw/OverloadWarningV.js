import { BaseV }          from '../vw/BaseV.js';

export class OverloadWarningV extends BaseV
{
  /**
   * Overview
   * ________________________________________________________________
   */
  draw(url, meta, size)
  {
    let erg = '';
    url = this.setUrlFeedProxyParam(url, 'lP');
    const title = this.escapeHtml(meta.title || url);

    erg += this.openPage();
    // an empty src would make the browser load the (huge) page again as image
    erg += (meta.image) ? '<img src="'+this.escapeHtml(meta.image)+'" width="196"><br>' : '';
    erg += '<h1>'+title+'</h1>';
    erg += '<p>'+this.escapeHtml(meta.description || 'No description available.')+'</p>';
    erg += '<hr>';
    erg += '<h3>Whoa!</h3>';
    erg += '<p>The page you\'re trying to load is pretty big (at least <strong>'+size+' KB</strong> before optimization) and might crash a retro browser. Click on the link below to open it anyway.</p>';
    erg += '<ul>';
    erg += '<li><a href="'+this.escapeHtml(url)+'">'+title+'</a></li>';
    erg += '</ul>';
    erg += this.closePage();

    return this.prepareHTML(erg);
  }

}
