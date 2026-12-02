import puppeteer, { type Browser } from '@cloudflare/puppeteer'

import type { CapturePage } from './hosted/types'

/** How long a browser with no page open stays up for the next screenshot. */
const KEEP_ALIVE_MS = 10 * 60_000
const PAGE_TIMEOUT_MS = 20_000

/** A browser this server already runs and nobody is connected to, or a new one. */
async function connect(binding: Fetcher): Promise<Browser> {
  const sessions = await puppeteer.sessions(binding)
  for (const session of sessions) {
    if (session.connectionId) continue
    try {
      return await puppeteer.connect(binding, session.sessionId)
    } catch {
      // Another call took it first; try the next one.
    }
  }
  return puppeteer.launch(binding, { keep_alive: KEEP_ALIVE_MS })
}

/**
 * Screenshots with Cloudflare Browser Rendering: each one in a page of its own, closed after;
 * the browser stays up for a few minutes so the next screenshot does not wait for a new one.
 */
export function captureWithBrowser(binding: Fetcher): CapturePage {
  return async (request) => {
    const browser = await connect(binding)
    try {
      const page = await browser.newPage()
      try {
        await page.setViewport({ width: request.width, height: request.height, deviceScaleFactor: request.scale })
        await page.setContent(request.html, { waitUntil: 'load', timeout: PAGE_TIMEOUT_MS })
        await page.evaluate('document.fonts.ready.then(() => true)')
        const image = await page.screenshot({
          type: request.format === 'JPG' ? 'jpeg' : 'png',
          ...(request.format === 'JPG' ? { quality: request.quality ?? 90 } : { omitBackground: true }),
          clip: { x: 0, y: 0, width: request.width, height: request.height }
        })
        return new Uint8Array(image)
      } finally {
        await page.close()
      }
    } catch {
      return null
    } finally {
      // Leaves the browser running for the next screenshot.
      browser.disconnect()
    }
  }
}
