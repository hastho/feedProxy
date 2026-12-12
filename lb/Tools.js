import fs                   from 'fs/promises';
import os                   from 'os';
import chardet              from 'chardet';

// we use the fetch() built into Node.js (undici)

// hop-by-hop / proxy specific headers that must not be forwarded upstream
const dropHeaders = ['host', 'connection', 'proxy-connection', 'keep-alive', 'proxy-authorization',
                     'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-length', 'accept-encoding'];

// retro fetch: try the URL (usually https) first, fall back to http if that fails on network level.
// `init` must only contain re-usable values (body as Buffer/string, never a stream).
export async function rFetchUrl(url, init = {})
{
  try
  {
    cLog('loading', url);
    return await fetch(url, init);
  }
  catch (error)
  {
    if (!/^https:/i.test(url)) throw error;

    const httpUrl = url.replace(/^https:/i, 'http:');
    cLog('failed, falling back to HTTP', httpUrl);
    try
    {
      return await fetch(httpUrl, init);
    }
    catch (error2)
    {
      cLog('loading failed with HTTPS and HTTP for', url, error2);
      throw error2;
    }
  }
}

// build fetch init options from the incoming (browser) request
export async function initFromRequest(srcReq)
{
  const init = { method: srcReq.method || 'GET' };

  if (init.method === 'POST')
  {
    const headers = {};
    for (const [name, value] of Object.entries(srcReq.headers))
    {
      if (!dropHeaders.includes(name.toLowerCase())) headers[name] = value;
    }
    init.headers = headers;
    init.body = await readRequestBody(srcReq);
  }
  else
  {
    // we only ever GET from upstream, everything else is not supported by retro browsers anyway
    init.method = 'GET';
  }

  return init;
}

export function readRequestBody(srcReq)
{
  return new Promise((resolve, reject) =>
  {
    const body = [];
    srcReq.on('data', chunk => body.push(chunk));
    srcReq.on('end', () => resolve(Buffer.concat(body)));
    srcReq.on('error', reject);
  });
}

// decode a HTML buffer: prefer the charset of the Content-Type header, then chardet, then UTF-8
export function decodeText(buffer, contentType = '')
{
  const candidates = [];
  const m = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType || '');
  if (m) candidates.push(m[1]);

  const detected = chardet.detect(buffer);
  if (detected) candidates.push(detected);

  candidates.push('utf-8');

  for (const enc of candidates)
  {
    try
    {
      return new TextDecoder(enc).decode(buffer);
    }
    catch (err)
    {
      cLog('unsupported encoding', enc);
    }
  }
  return buffer.toString();
}

export async function isRss(url)
{
  try
  {
    let response = await rFetchUrl(url, { method: 'HEAD' });
    if (!response.ok)
    {
      // some servers don't implement HEAD correctly, retry with GET and drop the body
      response = await rFetchUrl(url);
      await response.body?.cancel();
    }
    const type = response.headers.get('content-type') || '';
    return (response.ok && type.includes('xml'));
  }
  catch (err)
  {
    cLog(err);
    return false;
  }
}

// send a complete response; GEOS needs a correct Content-Length
export function sendResponse(res, contentType, body, status = 200)
{
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body || '', 'utf8');
  res.writeHead(status, {
    'Content-Type': contentType || 'text/html',
    'Content-Length': buf.length
  });
  res.end(buf);
}

export function reworkURL(url)
{
  const u = new URL(url);
  if (u.port === '80') u.port = ''; // retro browsers might add the default port explicitly
  u.protocol = 'https:';
  url = u.toString();
  if (u.pathname === '/' && !u.search && !u.hash)
  {
    url = url.replace(/\/$/, ''); // remove trailing slash of the bare domain, so url == tld
  }

  return url;
}

// true if a request for reqUrl was redirected to a cookie consent page (consent or pay walls)
export function isConsentRedirect(reqUrl, finalUrl)
{
  try
  {
    const req = new URL(reqUrl);
    const fin = new URL(finalUrl);
    const same = (u) => u.host.replace(/^www\./i, '') + u.pathname.replace(/\/+$/, '');
    if (same(req) === same(fin)) return false;

    if (/^consent\./i.test(fin.hostname)) return true; // e.g. consent.yahoo.com
    return /(consent|zustimmung|einwilligung|cookie|gdpr|privacy-?(gate|wall)|\/cmp\b)/i.test(fin.pathname + fin.search);
  }
  catch (err)
  {
    return false;
  }
}

export function tldFromUrl(url)
{
  const p = new URL(url);
  return (p.protocol + '//' + p.host).toLowerCase();
}

// resolve a (possibly relative) URL against a base, returns '' for unusable input
export function absoluteUrl(href, base)
{
  if (!href) return '';
  try
  {
    return new URL(href.trim(), base).toString();
  }
  catch (err)
  {
    return '';
  }
}

export async function readFile(filePath)
{
  const data = await fs.readFile(filePath);
  return data.toString();
}

export function getLocalIP()
{
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces))
  {
    for (const iface of interfaces[name])
    {
      const {address, family, internal} = iface;
      if ((family === 'IPv4' || family === 4) && !internal)
      {
        return address;
      }
    }
  }
  return null;
}

// conditional logging
export function cLog(...args)
{
  if (globalThis.verboseLogging)
  {
    console.log(...args);
  }
}
