import imgManip from 'sharp';
import { geo256c } from '../config/geo256c.js';

// keep memory low on small machines (Raspberry Pi)
imgManip.cache(false);

// nearest palette colour, memoised on 6 bits per channel (64^3 entries)
const paletteLookup = new Int16Array(1 << 18).fill(-1);

function nearestPaletteIndex(r, g, b)
{
  const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
  let idx = paletteLookup[key];
  if (idx === -1)
  {
    let minDistance = Infinity;
    for (let i = 0; i < geo256c.length; i++)
    {
      const c = geo256c[i];
      const dr = r - c[0], dg = g - c[1], db = b - c[2];
      const distance = dr * dr + dg * dg + db * db;
      if (distance < minDistance)
      {
        minDistance = distance;
        idx = i;
      }
    }
    paletteLookup[key] = idx;
  }
  return idx;
}

export class ImageProcessor
{

  constructor(prefs)
  {
    this.prefs = prefs;
  }

  /**
   * @param input  Buffer with the original image
   * @returns      Buffer with the GIF (or JPEG) for the retro browser
   */
  async get(input)
  {
    const background = (this.prefs.outputLightOrDark == 'dark') ? '#000000' : '#ffffff';

    // resize first: everything after that works on small images only
    const pipeline = imgManip(input, { failOn: 'none', limitInputPixels: 40000000 })
      .rotate() // respect EXIF orientation
      .resize({ width: this.prefs.imagesSize, withoutEnlargement: true })
      .flatten({ background: background }) // GIF/JPEG transparency doesn't work well with retro browsers
      .toColourspace('srgb');

    if (this.prefs.imagesAsJpeg)
    {
      return await pipeline.jpeg({ quality: 75 }).toBuffer();
    }

    if (this.prefs.imagesGeosPalette === false)
    {
      return await pipeline.gif().toBuffer();
    }

    const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
    this.toGeosColors(data, info.width, info.height, info.channels);

    // the image consists of palette colours only now, so the GIF encoder must not dither again
    return await imgManip(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
      .gif({ dither: 0 })
      .toBuffer();
  }

  /**
   * Map the image to the GEOS system palette, using Floyd-Steinberg dithering,
   * so GEOS displays it as intended instead of doing its own (cruder) mapping.
   */
  toGeosColors(image, width, height, channels)
  {
    const rowLen = width * 3;
    let cur = new Float32Array(rowLen);
    let next = new Float32Array(rowLen);
    const clamp = (v) => (v < 0) ? 0 : ((v > 255) ? 255 : v);

    for (let y = 0; y < height; y++)
    {
      for (let x = 0; x < width; x++)
      {
        const p = (y * width + x) * channels;
        const e = x * 3;

        const r = clamp(image[p]     + cur[e]);
        const g = clamp(image[p + 1] + cur[e + 1]);
        const b = clamp(image[p + 2] + cur[e + 2]);

        const c = geo256c[nearestPaletteIndex(r | 0, g | 0, b | 0)];
        image[p]     = c[0];
        image[p + 1] = c[1];
        image[p + 2] = c[2];

        const err = [r - c[0], g - c[1], b - c[2]];
        for (let k = 0; k < 3; k++)
        {
          if (x + 1 < width) cur[e + 3 + k] += err[k] * 7 / 16;
          if (x > 0)         next[e - 3 + k] += err[k] * 3 / 16;
                             next[e + k]     += err[k] * 5 / 16;
          if (x + 1 < width) next[e + 3 + k] += err[k] * 1 / 16;
        }
      }
      [cur, next] = [next, cur];
      next.fill(0);
    }

    return image;
  }
}
