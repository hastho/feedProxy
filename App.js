// foreign modules
import process              from 'process';
import * as http            from 'http';

// Our own modules
import * as tools           from './lb/Tools.js';
import { ControlC }         from './ct/ControlC.js';
import { Payload }          from './lb/Payload.js';

// Globals
const hostname = '0.0.0.0';
const port = (process.argv[2] !== undefined) ? parseInt(process.argv[2], 10) : 8080;
globalThis.verboseLogging = (process.argv[3] == '-v');

class App
{
  async init()
  {
    // config must be loaded before the first request comes in
    this.cntrl = new ControlC();
    await this.cntrl.init();
  }

  started()
  {
    console.log('***feedProxy***');
    console.log('Bound to '+hostname+':'+port);
    console.log('Local IP:', tools.getLocalIP());
    console.log('Verbose logging:', (globalThis.verboseLogging === true) ? 'on' : 'off');
    console.log('Cobbled together by MeyerK 2022/10ff.');
    console.log('Running, waiting for requests (hit Ctrl+C to exit).');
    console.log();
  }

  async router(request, response)
  {
    let wasProcessed = false;
    let payload = null;

    try
    {
      payload = await new Payload(this.cntrl.prefs).get(request);
      console.log('working on request', payload.url, payload.mimeType, (payload.size !== undefined) ? payload.size+' KB' : '');

      const steps = [
        'imageProxyC',   // image - proxy image, convert to GIF if not GIF yet
        'forumC',        // WoltLab forum: boards, topics and posts as simple pages
        'indexAsFeedC',  // Process top level domain as feed (if one exists)?
        'consentWallC',  // redirected to a cookie consent page: notice with the feed's summary
        'readerableC',   // process as article?
        'strippedC',     // process as downcycle?
        'passthroughC',  // if not processed, passthru - hopefully just big text files or binary downloads...
        'emptyC'         // if still not processed (error...?): return empty, works best.
      ];

      for (const step of steps)
      {
        wasProcessed = await this.cntrl[step](request, response, payload);
        if (wasProcessed) break;
      }

      console.log('done with request', payload.url);
      console.log('');
    }
    catch (e)
    {
      console.log('processing as error', request.url, e);
      if (!response.headersSent)
      {
        tools.sendResponse(response, 'text/html', '');
      }
      else
      {
        response.end();
      }
    }
    finally
    {
      Payload.release(payload);
    }
  }
}

const app = new App();
await app.init();

const server = http.createServer(app.router.bind(app));
server.listen(port, hostname, app.started.bind(app));
