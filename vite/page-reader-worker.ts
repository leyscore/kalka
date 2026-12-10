// The demo site's Worker (demo.kalka.design, `.github/workflows/demo.yml`): the built web app as
// static assets, the page reader at `/api/page` and the page capture at `/api/capture` for Open
// from a URL. The capture runs in Cloudflare's Browser Run, one browser per request, closed after.

import { launch } from '@cloudflare/playwright'

import { takeCapture, type CountStore } from './capture-quota'
import {
  CaptureBusyError,
  PAGE_CAPTURE_PATH,
  capturePage,
  type CaptureBrowser
} from './page-capture'
import { PAGE_READER_PATH, readPage } from './page-reader'

/** Where the demo build puts the page capture script among its static files. */
const PAGE_CAPTURE_SCRIPT = '/_kalka/page-capture.js'

interface DemoEnv {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  /** The Browser Run binding; without it, the app falls back on the page reader. */
  BROWSER?: Parameters<typeof launch>[0]
  /** Where the day's captures are counted (`vite/capture-quota.ts`); uncapped without it. */
  CAPTURE_COUNTS?: CountStore
}

/** A browser from Browser Run; a refusal for want of browsers or time is the service being busy. */
async function openBrowser(env: DemoEnv): Promise<CaptureBrowser> {
  if (!env.BROWSER) throw new Error('The demo has no browser.')
  if (env.CAPTURE_COUNTS && !(await takeCapture(env.CAPTURE_COUNTS, new Date())))
    throw new CaptureBusyError("The day's captures are spent.")
  try {
    // Kept alive only as long as the capture: the time a browser stays open is what is counted.
    const browser = await launch(env.BROWSER, { keep_alive: 10_000 })
    return { newTab: () => browser.newPage(), close: () => browser.close() }
  } catch (error) {
    throw /\b429\b|limit|quota/i.test(String(error)) ? new CaptureBusyError(error) : error
  }
}

export default {
  fetch(request: Request, env: DemoEnv): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === PAGE_READER_PATH) return readPage(request)
    if (url.pathname === PAGE_CAPTURE_PATH)
      return capturePage(
        request,
        () => openBrowser(env),
        async () => {
          const script = await env.ASSETS.fetch(new Request(new URL(PAGE_CAPTURE_SCRIPT, url)))
          if (!script.ok) throw new Error('The page capture script is missing.')
          return script.text()
        }
      )
    return env.ASSETS.fetch(request)
  }
}
