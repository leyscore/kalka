import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { svgReferences } from '../src/content/capture'
import { fixturePage, launchBrowser, pageScript } from './helpers/browser'

describe('svgReferences', () => {
  test('finds what an SVG points to with use, paints and clips', () => {
    expect(
      svgReferences(
        '<svg><use href="#icon"></use><path style="fill: url(&quot;#fade&quot;)" clip-path="url(#round)"></path><use xlink:href="#icon"></use></svg>'
      )
    ).toEqual(['icon', 'fade', 'round'])
  })
})

const browser = await launchBrowser()
let script = ''

beforeAll(async () => {
  script = await pageScript(join(import.meta.dir, '..', 'src', 'content', 'capture.ts'), [
    'captureElement'
  ])
  // The first page starts the browser's renderer, which on a busy machine takes longer than a test.
  if (browser) await copyOf('<p id="root"></p>')
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

/** The copy of the page's `#root`, as Open from a URL takes it. */
async function copyOf(body: string, head = ''): Promise<string> {
  if (!browser) throw new Error('No browser')
  const page = await fixturePage(browser, script, body, head)
  const html = (await page.evaluate(
    "window.captureElement(document.getElementById('root'), 'kalka').html"
  )) as string
  await page.close()
  return html
}

describe.skipIf(browser === null)('copying a page', () => {
  test('writes the line numbers a code block counts with CSS counters', async () => {
    const html = await copyOf(
      `<pre id="root"><code><span class="line">a</span><span class="line">b</span></code></pre>`,
      `<style>code{counter-reset:line}.line{display:block}
      .line::before{counter-increment:line;content:counter(line);margin-right:8px}</style>`
    )
    expect(html).toMatch(/<span[^>]*>1<\/span>a/)
    expect(html).toMatch(/<span[^>]*>2<\/span>b/)
  })

  test('brings the sprite an icon draws with use into the icon', async () => {
    const html = await copyOf(
      `<svg style="display:none"><symbol id="logo" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"></circle></symbol></svg>
      <div id="root"><svg width="20" height="20"><use href="#logo"></use></svg></div>`
    )
    expect(html).toContain('<symbol id="logo"')
    expect(html).toContain('<circle')
  })

  test('keeps a box that isolates its layers, so those behind its children stay above its background', async () => {
    const html = await copyOf(
      `<section id="root" style="isolation:isolate;position:relative;background:#00f;height:100px">
        <div style="position:absolute;inset:0;z-index:-1;background:#fff"></div></section>`
    )
    expect(html).toContain('isolation: isolate')
  })

  test('writes the text style a button takes from its parent, which a button does not inherit', async () => {
    const html = await copyOf(
      `<h1 id="root" style="color:#fff;background:#00f;font-size:40px">It is <button style="all:unset;color:inherit;font:inherit">yours.</button></h1>`
    )
    expect(html).toMatch(/<button[^>]*style="[^"]*color: rgb\(255, 255, 255\)/)
    expect(html).toMatch(/<button[^>]*style="[^"]*font-size: 40px/)
  })
})
