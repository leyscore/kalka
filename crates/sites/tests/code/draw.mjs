// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Gives the pages a browser makes with their scripts, as the app has them from the web view of the system: an address
// on each line it is told, then how long the page is and the page. With Playwright.
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'

const { chromium } = createRequire(import.meta.url)('playwright')
// No trial goes out: a picture that is elsewhere is not waited for.
const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] })
const page = await browser.newPage()
let failed = null
page.on('pageerror', (e) => (failed ??= String(e)))
// Loaded again by the tool, it begins again.
page.on('framenavigated', () => (failed = null))
for await (const line of createInterface({ input: process.stdin })) {
  const [url] = line.split(' ', 1)
  const until = line.slice(url.length + 1)
  const since = Date.now()
  failed = null
  // The tool may load it again before it is there.
  await page.goto(url, { waitUntil: 'load' }).catch(() => page.waitForLoadState('load').catch(() => {}))
  // Until what makes the page itself is there, when one can know it.
  while (until && !failed && Date.now() - since < 6000 && !(await page.$(`${until},vite-error-overlay`).catch(() => null))) await new Promise((r) => setTimeout(r, 40))
  // Until nothing moves any more.
  const read = () =>
    page.evaluate(async () => {
      let [last, same] = ['', 0]
      for (let i = 0; i < 100; i++) {
        const now = document.documentElement.outerHTML
        same = now === last ? same + 1 : 0
        if (same && document.querySelector('[data-kalka-at], vite-error-overlay') && !document.querySelector('astro-island[client="only"]:empty')) break
        // Nothing comes: it is broken.
        if (same > 12) break
        last = now
        await new Promise((r) => setTimeout(r, 60))
      }
      return `<!DOCTYPE html>${document.documentElement.outerHTML}`
    })
  // The tool may load the page again meanwhile.
  let html
  for (let i = 0; i < 5 && !html; i++) html = await read().catch(() => page.waitForLoadState('load').then(() => '', () => ''))
  // What went wrong, when nothing else is there: with a sign before the number.
  const lost = failed && !/data-kalka-at|vite-error-overlay|data-astro-source/.test(html ?? '')
  const all = Buffer.from(lost ? failed : (html ?? ''))
  process.stdout.write(`${lost ? '-' : ''}${all.length}\n`)
  process.stdout.write(all)
  // Left open, it would load itself again at each change, and stand in the way of the next one.
  await page.goto('about:blank').catch(() => {})
}
await browser.close()
