import { describe, expect, test } from 'bun:test'

import { sampleProjectFont } from '#core-tests/helpers/project-fonts'

import { unzipSync } from 'fflate'

import { createPrototypeReaction, SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { exportSite, exportSiteArchive } from '#core/io/formats/site'
import { siteLinks, siteScreens } from '#core/io/formats/site/screens'

const DOCUMENT = { scope: 'document' } as const
const SCREEN = { width: 1440, height: 900 }

function screenOn(graph: SceneGraph, page: string, name: string, size = SCREEN): SceneNode {
  return graph.createNode('FRAME', page, { name, ...size })
}

describe('the screens of a site', () => {
  test('are the large frames of every page, each at an address of its own', () => {
    const graph = new SceneGraph()
    const canvas = graph.getPages()[0].id
    screenOn(graph, canvas, 'Home page')
    screenOn(graph, canvas, 'Tarifs & Équipe')
    screenOn(graph, canvas, 'Tarifs, équipe')
    screenOn(graph, canvas, 'Icon', { width: 24, height: 24 })
    const routes = siteScreens(graph, DOCUMENT).map(({ route }) => route)
    expect(routes).toEqual(['/', '/tarifs-equipe', '/tarifs-equipe-2'])
  })

  test('take the name of their canvas page when theirs only says what they are', () => {
    const graph = new SceneGraph()
    screenOn(graph, graph.getPages()[0].id, 'Desktop')
    screenOn(graph, graph.addPage('Русский').id, 'Desktop')
    screenOn(graph, graph.addPage('日本語').id, 'Desktop')
    const slugs = siteScreens(graph, DOCUMENT).map(({ slug }) => slug)
    expect(slugs).toEqual(['index', 'русский', '日本語'])
  })

  test('are named in plain letters where a framework takes no others', () => {
    const graph = new SceneGraph()
    const canvas = graph.getPages()[0].id
    for (const name of ['Home', 'Tarifs & Équipe', '日本語']) screenOn(graph, canvas, name)
    const addresses = { isLatin: true, route: (slug: string) => `/pages/${slug}` }
    const routes = siteScreens(graph, DOCUMENT, addresses).map(({ route }) => route)
    expect(routes).toEqual(['/', '/pages/tarifs-equipe', '/pages/page'])
  })

  test('are linked by what the prototype says, the one called Home being at /', () => {
    const graph = new SceneGraph()
    const canvas = graph.getPages()[0].id
    const plans = screenOn(graph, canvas, 'Plans')
    const home = screenOn(graph, canvas, 'Home')
    const button = graph.createNode('FRAME', home.id, {
      name: 'Go',
      reactions: [createPrototypeReaction(plans.id)]
    })
    const screens = siteScreens(graph, DOCUMENT)
    expect(screens.map(({ route }) => route)).toEqual(['/plans', '/'])
    expect(siteLinks(graph, screens).get(button.id)).toBe('/plans')
  })
})

test('a drawn document becomes a project named after it, with a page for each screen', async () => {
  const graph = new SceneGraph()
  const canvas = graph.getPages()[0].id
  const home = screenOn(graph, canvas, 'Home')
  graph.createNode('TEXT', home.id, { name: 'Title', text: 'Weather {now}' })
  screenOn(graph, canvas, 'Plans')
  const files = await exportSite(graph, DOCUMENT, 'astro', { name: 'Été 2026', fonts: false })
  const text = (path: string) => String(files.find((file) => file.path === path)?.content)
  expect(JSON.parse(text('package.json')).name).toBe('ete-2026')
  expect(text('src/pages/index.astro')).toContain('Weather &#123;now&#125;')
  expect(text('src/pages/plans.astro')).toContain('title="Plans"')
})

test('a Shopify theme links its pages where a store has them', async () => {
  const graph = new SceneGraph()
  const canvas = graph.getPages()[0].id
  const home = screenOn(graph, canvas, 'Home')
  const plans = screenOn(graph, canvas, 'Plans')
  const button = graph.createNode('FRAME', home.id, {
    name: 'Go',
    reactions: [createPrototypeReaction(plans.id)]
  })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'See the plans' })
  const files = await exportSite(graph, DOCUMENT, 'shopify', { fonts: false })
  const written = files.map(({ content }) => String(content)).join('')
  expect(files.map(({ path }) => path)).toContain('layout/theme.liquid')
  expect(written).toContain('"/pages/plans"')
})

test('a screen that is kept as its code has the files of its fonts', async () => {
  const graph = new SceneGraph()
  const home = screenOn(graph, graph.getPages()[0].id, 'Home')
  graph.createNode('TEXT', home.id, { text: 'Hello', fontFamily: 'Inter Tight', fontWeight: 600 })
  graph.setProjectFont(sampleProjectFont())
  graph.updateNode(home.id, { written: { html: '<body><p>Hello</p></body>' } })
  const files = await exportSite(graph, DOCUMENT, 'shopify')
  expect(files.map(({ path }) => path)).toContain('assets/fonts.css')
})

test('a WordPress theme is zipped in a folder of its name, as WordPress installs it', async () => {
  const graph = new SceneGraph()
  screenOn(graph, graph.getPages()[0].id, 'Home')
  const options = { name: 'Été 2026', fonts: false }
  const paths = Object.keys(
    unzipSync(await exportSiteArchive(graph, DOCUMENT, 'wordpress', options))
  )
  expect(paths).toContain('ete-2026/style.css')
  expect(paths.every((path) => path.startsWith('ete-2026/'))).toBe(true)
})

test('a document without a layer has no site', () => {
  expect(exportSite(new SceneGraph(), DOCUMENT, 'astro')).rejects.toThrow('Nothing to export')
})
