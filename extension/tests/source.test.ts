import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { join } from 'node:path'

import { parseCSS } from '../src/content/source/parse'
import {
  atRest,
  outsideNesting,
  selectorEndings,
  selectorList
} from '../src/content/source/selectors'
import { fixturePage, launchBrowser, pageScript } from './helpers/browser'

describe('parseCSS', () => {
  test('keeps a shorthand that holds a variable, and a nested rule in its own', () => {
    expect(parseCSS('.a{/* } */mask:var(--icon) no-repeat;&:hover{color:red}margin:0}')).toEqual([
      {
        prelude: '.a',
        declarations: 'mask:var(--icon) no-repeat; margin:0',
        children: [{ prelude: '&:hover', declarations: 'color:red', children: [] }]
      }
    ])
  })

  test('reads no rule in strings, addresses and escapes', () => {
    const css = String.raw`@layer a,b;.md\:x{content:"}{";background:url(data:image/svg+xml;utf8,<a>{)}`
    expect(parseCSS(css)).toEqual([
      { prelude: '@layer a,b', declarations: null, children: [] },
      {
        prelude: String.raw`.md\:x`,
        declarations: 'content:"}{"; background:url(data:image/svg+xml;utf8,<a>{)',
        children: []
      }
    ])
  })
})

describe('selectors', () => {
  test('finds the elements a rule is about whatever their state', () => {
    expect(atRest('.a:hover > b::before')).toBe('.a > b')
    expect(atRest('.a > :focus-visible')).toBe('.a > *')
    expect(atRest('.a:not(:hover)')).toBe('.a')
    expect(atRest(String.raw`.hover\:red:hover`)).toBe(String.raw`.hover\:red`)
  })

  test('splits lists and loses the beginning of a selector', () => {
    expect(selectorList('a:is(b, c), [title="x, y"] d')).toEqual(['a:is(b, c)', '[title="x, y"] d'])
    expect(selectorEndings('.dark .a > b')).toEqual(['.dark .a > b', '.a > b', 'b'])
    expect(outsideNesting('&:hover, b', '.a')).toBe(':is(.a):hover, :is(.a) b')
  })
})

const browser = await launchBrowser()
let script = ''

beforeAll(async () => {
  script = await pageScript(join(import.meta.dir, '..', 'src', 'content', 'source', 'index.ts'), [
    'captureSource'
  ])
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

interface SourceCopy {
  html: string
  original: object[]
  alone: object[]
}

/** The page's `#root` with its own code, and how it looks alone; null where that cannot be kept. */
async function sourceOf(body: string, css: string) {
  if (!browser) throw new Error('No browser')
  const page = await fixturePage(
    browser,
    script,
    body,
    `<style>#root{background-color:white}${css}</style>`
  )
  const result = await page.evaluate<SourceCopy | null>(`(async () => {
    const copy = await window.captureSource(document.getElementById('root'))
    if (!copy) return null
    const look = (root) => [root, ...root.querySelectorAll('*')].map((element) => {
      const { color, fontSize, paddingLeft, backgroundColor } = getComputedStyle(element)
      const { width, height } = element.getBoundingClientRect()
      return { color, fontSize, paddingLeft, backgroundColor, width, height }
    })
    const original = look(document.getElementById('root'))
    document.head.replaceChildren()
    document.body.innerHTML = copy.html
    return { html: copy.html, original, alone: look(document.querySelector('[data-kalka-source]:not(style)')) }
  })()`)
  await page.close()
  return result
}

describe.skipIf(browser === null)('copying the HTML and CSS of a site', () => {
  test('keeps the rules about the element as they are written, and no others', async () => {
    const copy = await sourceOf(
      '<div id="root" class="card"><a href="/x">Go</a></div><p class="other">Out</p>',
      `.card{padding:1rem}.card a{color:red}.card a:hover{color:blue}.other{color:green}
      .card::after{content:"→"}@media (max-width:600px){.card{padding:0}}
      .card a{animation:none}@keyframes spin{to{rotate:1turn}}.card a:focus{animation:spin 1s}`
    )
    expect(copy?.html).toContain('.card { padding:1rem }')
    expect(copy?.html).toContain('.card a:hover { color:blue }')
    expect(copy?.html).toContain('.card::after { content:"→" }')
    expect(copy?.html).toContain('@media (max-width:600px)')
    expect(copy?.html).toContain('@keyframes spin')
    expect(copy?.html).not.toContain('.other')
    expect(copy?.alone).toEqual(copy?.original)
  })

  const around: [name: string, body: string, css: string][] = [
    [
      'variables set around it',
      '<main style="--pad:12px;--ink:rgb(9,8,7)"><div id="root"><p>One</p></div></main>',
      '#root{padding:var(--pad)}p{color:var(--ink)}'
    ],
    [
      'rules and text styles that begin outside it',
      '<main class="dark"><section id="root"><p>One</p></section></main>',
      '.dark{color:rgb(200,200,200);font-size:20px}.dark #root p{padding-left:7px;background-color:rgb(1,2,3)}'
    ],
    [
      'lengths that follow the text size of its page',
      '<section id="root"><p>One</p></section>',
      'html{font-size:10px}p{font-size:2rem;padding-left:1.5rem}'
    ],
    [
      'the look of this width, narrower than the page',
      '<div id="root"><p>One</p></div>',
      '#root{width:300px}@media (max-width:500px){p{padding-left:40px}}@media (min-width:501px){p{padding-left:3px}}'
    ],
    [
      'layers and nested rules',
      '<div id="root"><p>One</p></div>',
      '@layer base,look;@layer look{#root{& p{padding-left:5px}}}@layer base{#root p{padding-left:9px}}'
    ]
  ]
  test.each(around)('keeps %s', async (_name, body, css) => {
    const copy = await sourceOf(body, css)
    expect(copy?.alone).toEqual(copy?.original)
  })

  test('copies the body as a page of its own, all that its window scrolls', async () => {
    if (!browser) throw new Error('No browser')
    const page = await fixturePage(
      browser,
      script,
      `<header>Top</header><main><a href="/x">Go</a></main><footer>End</footer><p-news></p-news>
      <script>
        const root = document.querySelector('p-news').attachShadow({ mode: 'open' })
        root.innerHTML = '<div style="position:absolute;width:1px;height:1px;overflow:hidden">Page</div>'
      </script>`,
      `<style>html,body{height:100%}body{margin:0;background:black}main{height:3000px}
      a:hover{color:red}</style>`
    )
    const html = await page.evaluate<string | undefined>(
      `window.captureSource(document.body).then((copy) => copy?.html)`
    )
    expect(html).toStartWith('<!doctype html>')
    expect(html).toContain('a:hover { color:red }')
    expect(html).toMatch(/<body [^>]*data-kalka-width="1440"/)
    expect(html).toMatch(/<body [^>]*min-height: 30\d\dpx/)
    expect(html).not.toContain('p-news')
    await page.setContent(html ?? '')
    const texts = await page.locator('body > *').allTextContents()
    expect(texts.map((text) => text.trim())).toEqual(['Top', 'Go', 'End'])
    await page.close()
  })

  test('has no copy of an element that a component draws', async () => {
    const copy = await sourceOf(
      `<div id="root"><p-card></p-card></div><script>
        document.querySelector('p-card').attachShadow({ mode: 'open' }).innerHTML = '<p>One</p>'
      </script>`,
      ''
    )
    expect(copy).toBeNull()
  })

  test('leaves on the page what the site keeps for itself', async () => {
    const copy = await sourceOf(
      `<form id="root" onsubmit="go()" data-user="me" data-theme="ink"><input type="hidden" value="token">
      <input type="password" value="hunter2"><script>secret()</script></form>`,
      '[data-theme]{color:red}'
    )
    for (const kept of ['token', 'hunter2', 'secret', 'go()', 'data-user'])
      expect(copy?.html).not.toContain(kept)
    expect(copy?.html).toContain('data-theme="ink"')
  })
})
