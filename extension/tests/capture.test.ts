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

  test('copies what the slots of a component show, and leaves its closed menu out', async () => {
    const menu = (host: string) => `<my-menu>
      <template shadowrootmode="open"><style>:host { display: ${host} }</style>
        <b>Logo</b><slot name="button"></slot><slot name="menu" hidden></slot>
        <slot name="note">No note</slot></template>
      <button slot="button">Theme</button><ul slot="menu"><li>Dark</li></ul><i>In no slot</i>
    </my-menu>`
    for (const host of ['contents', 'block']) {
      const html = await copyOf(`<div id="root">${menu(host)}</div>`)
      const text = html
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
      expect(text).toBe('Logo Theme No note')
    }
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

/** What `read` sees of the page's `#root`, and of its copy alone on an empty page. */
async function besideCopy<T>(body: string, head: string, read: (root: HTMLElement) => T) {
  if (!browser) throw new Error('No browser')
  const page = await fixturePage(browser, script, body, head)
  const original = await page.locator('#root').evaluate(read)
  const html = await page.evaluate<string>(
    "window.captureElement(document.getElementById('root'), 'kalka').html"
  )
  await page.setContent(`<!doctype html><body style="margin:0">${html}</body>`)
  const copy = await page.locator('[data-kalka-source]').evaluate(read)
  await page.close()
  return { original, copy }
}

/** The size of the root and the place in it of each element inside. */
const boxes = (root: HTMLElement) => {
  const { left, top, width, height } = root.getBoundingClientRect()
  const inside = [...root.querySelectorAll('*')].map((element) => {
    const box = element.getBoundingClientRect()
    return [box.left - left, box.top - top, box.width, box.height].map(Math.round)
  })
  return [[Math.round(width), Math.round(height)], ...inside]
}

describe.skipIf(browser === null)('a copy beside the page it comes from', () => {
  const same: [name: string, body: string, css: string][] = [
    [
      'a box limited in width, its padding outside that width',
      '<main id="root"><p>One</p></main>',
      '#root{max-width:500px;height:90px;padding:20px}'
    ],
    [
      'a field that counts its padding in its width',
      '<form id="root"><input placeholder="Search"></form>',
      '*{box-sizing:border-box}input{width:300px;height:40px;padding:8px 50px 8px 12px}'
    ],
    [
      'buttons in a line of text',
      '<p id="root">import <button>one</button> and <button>two</button> from here</p>',
      'button{display:inline;padding:0;border:0;font:inherit}'
    ],
    [
      'a button with words and an element side by side',
      '<div id="root"><button>Save <b>all</b> files</button></div>',
      'button{width:240px;height:44px}'
    ],
    [
      'text cut after two lines',
      '<div id="root"><p>One two three four five six seven eight nine ten eleven twelve</p></div>',
      'p{width:120px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}'
    ],
    [
      'text in columns, floats and a table with single borders',
      '<div id="root"><div class="c">One two three four five six seven</div><i>Left</i><p>Beside</p><table><tr><td>A</td><td>B</td></tr></table></div>',
      '#root{width:300px}.c{columns:2}i{float:left;width:80px;height:60px}table{border-collapse:collapse}td{border:4px solid}'
    ],
    [
      'what follows a box of no height with something in it',
      '<div id="root"><div class="none"><p>Over</p></div><p>Under</p></div>',
      '.none{height:0}'
    ],
    [
      'a paragraph whose margins do not follow its text',
      '<div id="root"><p>One</p><p>Two</p></div>',
      'p{font-size:30px;margin:16px 0}'
    ]
  ]
  test.each(same)('keeps the place of %s', async (_name, body, css) => {
    const { original, copy } = await besideCopy(body, `<style>${css}</style>`, boxes)
    expect(copy).toEqual(original)
  })

  test('keeps a gradient in the letters, shadows and outlines', async () => {
    const { original, copy } = await besideCopy(
      '<div id="root"><h1>Title</h1></div>',
      `<style>h1{background:linear-gradient(red,blue);background-clip:text;-webkit-text-fill-color:transparent;
      text-shadow:0 2px 2px red;outline:3px solid green}</style>`,
      (root) => {
        const style = getComputedStyle(root.querySelector('h1') ?? root)
        return ['background-clip', '-webkit-text-fill-color', 'text-shadow', 'outline'].map(
          (property) => style.getPropertyValue(property)
        )
      }
    )
    expect(copy).toEqual(original)
  })

  test('keeps a scrollbar as thin as the page has it, or hidden', async () => {
    const { copy } = await besideCopy(
      '<div id="root"><div class="thin">One</div><div class="none">Two</div></div>',
      `<style>div div{overflow-x:auto}.thin{scrollbar-width:thin;scrollbar-color:red blue}
      .none::-webkit-scrollbar{display:none}</style>`,
      (root) =>
        [...root.children].map((child) => {
          const { scrollbarWidth, scrollbarColor } = getComputedStyle(child)
          return [scrollbarWidth, scrollbarColor]
        })
    )
    expect(copy).toEqual([
      ['thin', 'rgb(255, 0, 0) rgb(0, 0, 255)'],
      ['none', 'auto']
    ])
  })

  test('leaves on the page what the site keeps for its scripts', async () => {
    const html = await copyOf('<p id="root" data-session="secret" title="Kept">One</p>')
    expect(html).not.toContain('secret')
    expect(html).toContain('title="Kept"')
  })

  test('leaves out what changes nothing', async () => {
    const html = await copyOf(
      '<div id="root" style="display:flex"><section style="position:relative;border:0 solid red">One</section></div>'
    )
    const [, section = ''] = /<section style="([^"]*)"/.exec(html) ?? []
    expect(section).toBe('display: block; position: relative')
  })
})
