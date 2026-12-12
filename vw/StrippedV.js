import { BaseV }             from '../vw/BaseV.js';

export class StrippedV extends BaseV
{
  draw(html)
  {
    return this.prepareHTML(html);
  }
}
