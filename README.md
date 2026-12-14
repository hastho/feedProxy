# feedProxy

**An HTTP proxy that makes modern news sites, blogs and forums usable in retro web browsers** – first of all the GEOS browser (Breadbox Ensemble, PC/GEOS, FreeGEOS), which only understands HTML 3.2, Latin-1 and has very little memory.

Modern pages need JavaScript for navigation, are hundreds of kilobytes big and full of large images. feedProxy sits between the retro browser and the web and turns them into something a 1990s browser can render:

- **Homepages become feed lists** – if a site offers an RSS/Atom feed, its homepage is shown as a simple list of headlines with teasers (also for sections, e.g. tagesschau.de Inland/Ausland)
- **Articles are extracted** with Mozilla Readability: just title, text and pictures
- **Other pages are stripped** of scripts, styles, menus, icons and everything else retro browsers can't handle, and shortened automatically if still too big for the browser's memory
- **Images are shrunk and converted to GIF** in the GEOS system palette (with dithering)
- **Text is converted to ASCII + HTML entities**, `https://` links to `http://` (retro browsers can't do TLS – feedProxy fetches via HTTPS for them)
- **Retro pages** that declare HTML 2.0/3.2/4.0 are passed through unchanged
- **WoltLab forums** (e.g. the GEOS-InfoBase forum) get a dedicated, readable view with boards, topics, posts and page links
- **Consent walls**: articles behind "accept tracking or pay" walls get a notice with the teaser from the site's feed – feedProxy never gives consent on your behalf

## Quick start (Docker)

Images are available for `linux/amd64`, `linux/arm64` and `linux/arm/v7` (Raspberry Pi with 32-bit OS):

```sh
docker run -d --name feedproxy --restart unless-stopped -p 8080:8080 hastho/feedproxy:latest
```

Then set the proxy in your retro browser to the IP address of the machine running feedProxy, port **8080** (HTTP proxy), and open any web address, e.g. `http://www.tagesschau.de/`.

Logs: `docker logs -f feedproxy`

### Own configuration

feedProxy reads `prefs.json` and `feedProxySheet.csv` from `~/.feedProxy/` if they exist, otherwise the defaults in `config/`. In the container that is `/home/node/.feedProxy`:

```sh
mkdir -p ~/feedproxy-config
# start from the defaults: copy config/prefs.json and config/feedProxySheet.csv from this repository
docker run -d --name feedproxy -p 8080:8080 \
  -v ~/feedproxy-config:/home/node/.feedProxy:ro hastho/feedproxy:latest
```

A `prefs.json` there replaces the default one completely, so always start from a full copy.

## Running without Docker

Requires **Node.js 22** (≥ 22.22.2; Node 22 is the last line with 32-bit ARM builds) – on a Raspberry Pi **Raspberry Pi OS Bookworm** or newer (image processing needs glibc ≥ 2.36).

```sh
git clone https://github.com/hastho/feedProxy.git
cd feedProxy
npm install --omit=dev
node App.js 8080        # add -v for verbose logging: node App.js 8080 -v
```

`npm test` runs the unit and end-to-end tests.

## Preferences (`prefs.json`)

| Key | Default | Meaning |
|---|---|---|
| `imagesSize` | `384` | maximum image width in pixels |
| `imagesAsJpeg` | `false` | send JPEG instead of GIF |
| `imagesGeosPalette` | `true` | map GIFs to the GEOS 256 colour palette with dithering |
| `encodingUTF8toAsciiAndEntities` | `true` | convert text to ASCII and HTML entities |
| `encodingUseOlderHTMLEntities` | `true` | replace entities older GEOS versions don't know (`&ndash;`, `&euro;`, …) |
| `outputLightOrDark` | `"light"` | light or dark page colours |
| `outputFontFace` | `"Arial"` | font for generated pages |
| `outputMaxSize` | `256` | maximum size of a page sent to the browser, in KB – bigger pages are shortened |
| `outputTimeZone` | `"Europe/Berlin"` | time zone for dates in feed lists |
| `downcycleTags` | `script`, `style`, `nav`, … | elements removed from pages |
| `downcycleAttrs` / `downcycleDynAttrs` | `class`, `style`, `id` / `data-`, `aria-` | attributes (and attribute prefixes) removed |
| `downcycleDetectReaderable` | `true` | show article pages in the article view |
| `downcycleEnableForHTML4` | `true` | also process pages without HTML5 doctype |
| `passthroughRetroPages` | `true` | pass pages with retro doctypes through unchanged |
| `retroDoctypes` | `HTML 2.0`, `HTML 3.2`, `HTML 4.0`, … | doctypes counted as retro |
| `feedListLength` | `15` | entries shown in a feed list |
| `feedMinEntries` | `3` | feeds with fewer usable entries are not used |

## Feed hints (`feedProxySheet.csv`)

For sites whose homepage doesn't announce its feed, or announces the wrong one:

```csv
service,url,feedUrl
heise online,heise.de,https://www.heise.de/rss/heise-atom.xml
Tagesschau,tagesschau.de,https://www.tagesschau.de{path}/index~rss2.xml
BBC Business,bbc.com/business,https://feeds.bbci.co.uk/news/business/rss.xml
```

`url` is matched against the host name (sub domains included). `{path}` in `feedUrl` is replaced by the path of the requested page, so section pages like `/inland` use their own feed.

A `url` with a path matches that path and everything below it, in whole path segments (`bbc.com/news` doesn't match `bbc.com/newsround`). With a fixed `feedUrl` (no `{path}`) such a row is used for exactly that page only, so articles below it (`/business/articles/…`) still open as articles. Rows are checked top to bottom, so put rows with a path before a row for the whole host.

## Security

feedProxy is an open HTTP proxy without access control: anyone who can reach port 8080 can use it, also to reach other machines in your network. Run it in your local network only, never expose it to the internet.

## Credits

feedProxy was created by Konstantin Meyer ([HubertHuckevoll/feedProxy](https://github.com/HubertHuckevoll/feedProxy)). License: ISC.
