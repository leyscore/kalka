import { describe, expect, test } from 'bun:test'

import { astroProject } from '#dom-css/export'
import { transform } from '@astrojs/compiler-rs'

import { rebuilt, siteOf } from './rebuilt'

const link = (href: string, label: string, isHere: boolean) =>
  `<a href="${href}"${isHere ? ' class="here" aria-current="page"' : ''}>${label}</a>`

const header = (here: string) =>
  `<header class="top"><b>Nimbus</b>${link('/', 'Home', here === 'index')}${link('/plans', 'Plans', here === 'plans')}</header>`

const card = (title: string, text: string, extra = '') =>
  `<article class="card"><h3>${title}</h3><p>${text}</p><ul><li>All of it</li>${extra}</ul></article>`

const FOOTER = '<footer><p>Made by us</p></footer>'

const HOME = `${header('index')}<main><h1>Weather {now}</h1><div class="cards">${card('Fast', 'In 5 ms')}${card('Sure', 'Never &amp; ever', '<li><b>Tested</b></li>')}${card('Small', 'One file')}</div></main>${FOOTER}`
const PLANS = `${header('plans')}<main><h1>Plans</h1><p>Pick one.</p></main>${FOOTER}`

/** Text comes back without its entities. */
const plain = (html: string) => html.replaceAll('&amp;', '&')

describe('a site of several pages', () => {
  test('draws each page again exactly as it was', async () => {
    const site = await siteOf({ index: HOME, plans: PLANS })
    expect(rebuilt(site, 'index')).toBe(plain(HOME))
    expect(rebuilt(site, 'plans')).toBe(plain(PLANS))
  })

  test('says the header and the footer once, following the page they are on', async () => {
    const site = await siteOf({ index: HOME, plans: PLANS })
    const shared = site.layout.tree.flatMap((node) => (node.type === 'use' ? node.component : []))
    expect(shared).toEqual(['Header', 'Footer'])
    expect(site.layout.usesPage).toBe(true)
    const top = site.components.find(({ name }) => name === 'Header')
    expect(top?.props).toEqual([
      { name: 'page', type: 'choice', optional: false, options: ['index', 'plans'] }
    ])
  })

  test('leaves to each page a header with words of its own', async () => {
    const bodies = { index: '<header><b>One</b></header>', two: '<header><b>Two</b></header>' }
    const site = await siteOf(bodies)
    expect(site.layout.usesPage).toBe(false)
    expect(rebuilt(site, 'two')).toBe(bodies.two)
  })

  test('makes one component of cards drawn again and again', async () => {
    const site = await siteOf({ index: HOME })
    const found = site.components.find(({ name }) => name === 'Card')
    expect(found?.props.map(({ name }) => name)).toEqual(['title', 'text', 'children'])
  })

  test('keeps the rules all pages begin with in one stylesheet', async () => {
    const site = await siteOf({ index: HOME, plans: PLANS }, { css: 'a{color:red}' })
    expect(site.css).toContain('a{color:red}')
    expect(site.pages.map(({ css }) => css)).toEqual(['', ''])
  })
})

describe('an Astro project', () => {
  test('is made of files that Astro compiles', async () => {
    const files = astroProject(await siteOf({ index: HOME, plans: PLANS }))
    const templates = files.filter(({ path }) => path.endsWith('.astro'))
    expect(templates.map(({ path }) => path).toSorted()).toEqual([
      'src/components/Card.astro',
      'src/components/Cards.astro',
      'src/components/Footer.astro',
      'src/components/Header.astro',
      'src/layouts/Layout.astro',
      'src/pages/index.astro',
      'src/pages/plans.astro'
    ])
    for (const { path, content } of templates)
      expect(transform(String(content), { filename: path }).diagnostics).toEqual([])
  })

  test('leaves scripts of the page to the browser, as they are written', async () => {
    const script = '<script>window.ready = { a: 1 && 2 }</script>'
    const files = astroProject(await siteOf({ index: `<p>Hi</p>${script}` }))
    const page = files.find(({ path }) => path === 'src/pages/index.astro')
    expect(page?.content).toContain('<script is:inline>window.ready = { a: 1 && 2 }</script>')
  })
})

test('a component of the document takes its name, its variants and its words', async () => {
  const { SceneGraph } = await import('@kalka/scene-graph')
  const graph = new SceneGraph()
  const canvas = graph.getPages()[0].id
  const button = graph.createNode('COMPONENT', canvas, { name: 'Buy button' })
  const uses = [1, 2].map(() => graph.createInstance(button.id, canvas))
  const bodies = uses.map(
    (use, at) =>
      `<button data-kalka-node-id="${use?.id}" class="buy"><i></i><span>Buy ${at}</span></button>`
  )
  const site = await siteOf({ index: `<p>${bodies.join(' or ')}</p>` }, { graph })
  expect(site.components.map(({ name }) => name)).toEqual(['BuyButton'])
  expect(rebuilt(site, 'index')).toBe(
    '<p><button class="buy"><i></i><span>Buy 0</span></button> or <button class="buy"><i></i><span>Buy 1</span></button></p>'
  )
})
