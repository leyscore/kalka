import { describe, expect, test } from 'bun:test'

import { drawnByReact, fileOf } from './react-app'
import { siteOf } from './rebuilt'

const PAGE = 'src/routes/index.tsx'

/** What the page of one body is as JSX. */
const pageOf = async (body: string, css = '') =>
  fileOf(await siteOf({ index: body }, { css }), PAGE)

const bodyOf = (html: string) => /<body[^>]*>(.*)<\/body>/s.exec(html)?.[1]

describe('a React project', () => {
  const link = (href: string, label: string, isHere: boolean) =>
    `<a href="${href}"${isHere ? ' class="here" aria-current="page"' : ''}>${label}</a>`
  const header = (here: string) =>
    `<header class="top"><b>Nimbus</b>${link('/', 'Home', here === 'index')}${link('/plans', 'Plans', here === 'plans')}</header>`
  const card = (title: string, more = '') =>
    `<article class="card" style="color:red;-webkit-line-clamp:2"><h3>${title}</h3><p>In {ms} &amp; <i>less</i></p>${more}</article>`
  const bodies = {
    index: `${header('index')}<main><div class="cards">${card('Fast')}${card('Sure', '<ul><li>One</li></ul>')}${card('Small')}</div></main>`,
    plans: `${header('plans')}<main><h1>Plans</h1></main>`
  }

  test('draws every page as it was', async () => {
    const pages = await drawnByReact(await siteOf(bodies), ['index'])
    expect(bodyOf(pages.index)).toBe(bodies.index)
    const others = await drawnByReact(await siteOf(bodies), ['plans'])
    expect(bodyOf(others.plans)).toBe(bodies.plans)
  })

  test('types the props of a component, its styles included', async () => {
    const site = await siteOf({
      index: `<ul>${[1, 2, 3].map((n) => `<li class="row" style="width:${n}px"><b>${n}</b><button type="${n === 1 ? 'submit' : 'button'}">Go</button></li>`).join('')}</ul>`
    })
    const row = fileOf(site, 'src/components/Row.tsx')
    expect(row).toContain('style: CSSProperties')
    expect(row).toContain(`ComponentProps<"button">["type"]`)
  })
})

test('the dev server of a React project answers the preview of v0, on another host', async () => {
  const config = fileOf(await siteOf({ index: '<p>Hi</p>' }), 'vite.config.ts')
  expect(config).toContain(`allowedHosts: ['.vercel.run']`)
  // Nitro's own guard turns away what comes from another site, as such a preview does.
  expect(config).toContain(`(command === 'build' || isPreview) && nitro()`)
})

describe('spaces between elements', () => {
  test('are left out next to a block, and in what lays things out in a row', async () => {
    const blocks = await pageOf('<main>\n<p>One</p>\n<p>Two</p>\n</main>')
    const row = await pageOf('<nav>\n<a>One</a>\n<a>Two</a>\n</nav>', 'nav{display:flex}')
    for (const code of [blocks, row]) expect(code).not.toContain('{" "}')
  })

  test.each([
    ['in a line', ''],
    ['in a row only for wide windows', '@media (min-width:9px){nav{display:flex}}'],
    ['in a row that a class undoes', 'nav{display:flex}.wide nav{display:block}']
  ])('stay between links %s', async (_, css) => {
    expect(await pageOf('<nav><a>One</a>\n<a>Two</a></nav>', css)).toContain('</a>{" "}\n')
  })

  test('stay between blocks that some rule may put in a line', async () => {
    const code = await pageOf('<main><p>One</p>\n<p>Two</p></main>', '.x p{display:inline-block}')
    expect(code).toContain('</p>{" "}\n')
  })

  test('and line breaks all stay in preformatted text', async () => {
    const code = await pageOf('<pre>a  {\n  <b>b</b>\n}</pre>')
    expect(code).toContain('<pre>{`a  {\n  `}<b>b</b>{`\n}`}</pre>')
  })
})

describe('what React has other words for', () => {
  test('fields start with their value and stay open to change', async () => {
    const code = await pageOf(
      '<form><input value="Ann" tabindex="2" readonly><textarea>Hi</textarea><select><option>A</option><option selected>B</option></select></form>'
    )
    expect(code).toContain('<input defaultValue="Ann" tabIndex={2} readOnly />')
    expect(code).toContain('<textarea defaultValue="Hi" />')
    expect(code).toContain('<select defaultValue="B">')
  })

  test('scripts and code in attributes run through a helper the project then has', async () => {
    const site = await siteOf({
      index: '<p onclick="go(this)">Go</p><script>function go() {}</script>'
    })
    const page = fileOf(site, PAGE)
    expect(page).toContain('<p ref={inlineEvents({ onclick: "go(this)" })}>Go</p>')
    expect(page).toContain('<PageScript code={`function go() {}`} />')
    expect(fileOf(site, 'src/lib/page-script.tsx')).toContain('export function PageScript')
    expect(fileOf(site, 'src/lib/inline-events.ts')).toContain('export const inlineEvents')
  })

  test('a template stays HTML, for the browser to read', async () => {
    const code = await pageOf('<div><template shadowrootmode="open"><p>In</p></template></div>')
    expect(code).toContain('__html: `<template shadowrootmode="open"><p>In</p></template>`')
  })

  test('a page called Route has a file the router takes for a page', async () => {
    const site = await siteOf({ index: '<p>One</p>', route: '<p>Two</p>' })
    expect(fileOf(site, 'src/routes/[route].tsx')).toContain('createFileRoute("/route")')
  })

  test('the script of the controls is loaded once, by the root, when there is one', async () => {
    const root = 'src/routes/__root.tsx'
    const site = await siteOf({ index: '<p>One</p>' })
    expect(fileOf(site, root)).not.toContain('controls.js')
    const withScript = { ...site, script: 'run()\n' }
    expect(fileOf(withScript, root)).toContain('{ type: "module", src: "/scripts/controls.js" }')
    expect(fileOf(withScript, 'public/scripts/controls.js')).toContain('run()')
  })
})
