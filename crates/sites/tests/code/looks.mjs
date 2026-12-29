// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Sees in a browser, at three widths, that each page of a folder has the look the trial gave to one of its elements,
// and nothing where it was not asked: `node looks.mjs <folder>`, with Playwright.
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright')
const folder = process.argv[2]
const browser = await chromium.launch()
const page = await browser.newPage({ javaScriptEnabled: true })
await page.route('**', (r) => (r.request().url().startsWith('file:') ? r.continue() : r.abort()))
const wide = { 390: ['all', 'phone'], 834: ['all', 'tablet'], 1440: ['all'] }
const want = { color: 'rgb(1, 2, 3)', paddingTop: '33px', fontSize: '37px', opacity: '0.5' }
let [good, kept, wrong] = [0, 0, 0]
for (const name of readdirSync(folder).filter((n) => n.endsWith('.html'))) {
  const text = readFileSync(`${folder}/${name}`, 'utf8')
  const from = text.match(/^<!-- (\S+)/)[1]
  const keys = Object.keys(want).slice(0, text.match(/^<!-- \S+ (\S+)/)[1] === 'less' ? 3 : 4)
  const size = name.split('-')[1].split('.')[0]
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.setContent(text.replace(/<script[\s\S]*?<\/script>/g, ''), { waitUntil: 'domcontentloaded' })
  await page.addStyleTag({ content: '*{transition:none!important;animation:none!important}' })
  for (const w of Object.keys(wide)) {
    await page.setViewportSize({ width: +w, height: 900 })
    const has = await page.evaluate(
      ([from, keys]) =>
        [...document.querySelectorAll('[data-kalka-from]')]
          .filter((e) => e.getAttribute('data-kalka-from') === from)
          .map((e) => Object.fromEntries(keys.map((k) => [k, getComputedStyle(e)[k]]))),
      [from, keys],
    )
    const asked = wide[w].includes(size)
    for (const h of has) {
      const off = keys.filter((k) => (h[k] === want[k]) !== asked)
      // What the site says for a smaller screen stays: it is changed by choosing that size.
      if (off.length && size === 'all' && w < 1440) kept++
      else if (off.length) {
        wrong++
        console.log(`WRONG ${name} ${from} at ${w}: ${off.map((k) => `${k} ${h[k]}`).join(', ')}`)
      } else good++
    }
  }
}
await browser.close()
console.log(`${good} good, ${kept} the site says for that size, ${wrong} wrong`)
process.exit(wrong ? 1 : 0)
