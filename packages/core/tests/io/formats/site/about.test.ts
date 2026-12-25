import { describe, expect, test } from 'bun:test'

import { exportFigFile, initCodec, parseFigFile, SceneGraph, type SceneNode } from '@kalka/core'
import {
  imageDescription,
  imageDescriptionChange,
  pageDetails,
  pageDetailsChange,
  siteDetails,
  siteDetailsChange,
  type PageDetails,
  type SiteDetails
} from '@kalka/scene-graph'

import { readKalkaFolder, writeKalkaFolder } from '#core/io/formats/kalka'
import { createCanvasKitRasterCodec, initCanvasKit } from '#core/io/formats/raster'
import { exportSite, SHARE_SIZE, type SiteFramework } from '#core/io/formats/site'

const HOME: PageDetails = { title: 'Bikes & more', description: 'Fixed "today".' }
const SITE: SiteDetails = { name: 'Acme', address: 'acme.com', language: 'fr' }

/** A home page with a red logo, and a page that nothing is said of. */
function site(isPrepared = true) {
  const graph = new SceneGraph()
  const canvas = graph.getPages()[0].id
  const screen = (name: string, x: number): SceneNode =>
    graph.createNode('FRAME', canvas, { name, x, width: 600, height: 900 })
  const [home] = [screen('Home', 0), screen('Prices', 700)]
  const logo = graph.createNode('RECTANGLE', home.id, {
    name: 'Logo',
    width: 40,
    height: 20,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  if (isPrepared) {
    graph.updateNode(home.id, pageDetailsChange(home, HOME))
    graph.updateNode(logo.id, imageDescriptionChange(logo, 'The logo'))
    graph.updateNode(graph.rootId, siteDetailsChange(graph, { ...SITE, icon: logo.id }))
  }
  return graph
}

async function filesOf(framework: SiteFramework, graph = site()) {
  const files = await exportSite(graph, { scope: 'document' }, framework, { fonts: false })
  return new Map(files.map(({ path, content }) => [path, content]))
}

/** All the text of a project, with the spaces that a framework's writer is free to put left out. */
const wordsOf = (files: Map<string, string | Uint8Array>) =>
  [...files.values()].filter((content) => typeof content === 'string').join('\n')

describe('an exported site', () => {
  test('says what its pages are to search engines and in shared links', async () => {
    const files = await filesOf('astro')
    const home = String(files.get('src/pages/index.astro'))
    expect(home).toContain('content="https://acme.com/share/share-index.png"')
    expect(home).toContain('<link rel="canonical" href="https://acme.com/">')
    expect(home).toContain('Bikes &amp; more')
    expect(home).toContain('Fixed &quot;today&quot;.')
    expect(String(files.get('src/pages/prices.astro'))).toContain('Prices | Acme')
    expect(String(files.get('src/layouts/Layout.astro'))).toContain('<html lang="fr">')
    expect(String(files.get('public/sitemap.xml'))).toContain('<loc>https://acme.com/prices</loc>')
    expect(String(files.get('public/robots.txt'))).toContain('https://acme.com/sitemap.xml')
  })

  test('has the picture of its links and its icons, at the sizes they are shown', async () => {
    const files = await filesOf('astro')
    const codec = createCanvasKitRasterCodec(await initCanvasKit())
    const pictureAt = (path: string) => {
      const content = files.get(path)
      return typeof content === 'object' ? codec.decode(content) : null
    }
    expect(pictureAt('public/share/share-index.png')).toMatchObject(SHARE_SIZE)
    const icon = pictureAt('public/favicon.png')
    expect(icon).toMatchObject({ width: 96, height: 96 })
    // The logo is twice as wide as it is high, and is whole in the square.
    const pixel = (x: number, y: number) => [
      ...(icon?.data.slice((y * 96 + x) * 4, (y * 96 + x) * 4 + 4) ?? [])
    ]
    expect(pixel(48, 48)).toEqual([255, 0, 0, 255])
    expect(pixel(48, 8)).toEqual([0, 0, 0, 0])
  })

  test('says it in every framework, without an address where the platform has it', async () => {
    for (const framework of ['react', 'shopify', 'wordpress'] as const) {
      const files = await filesOf(framework)
      const words = wordsOf(files)
      expect(words).toContain('og:title')
      expect(words.includes('https://acme.com/')).toBe(framework === 'react')
    }
  })

  test('is as it was when nothing was prepared', async () => {
    const files = await filesOf('astro', site(false))
    const words = wordsOf(files)
    for (const added of ['og:', 'canonical', 'rel="icon"', 'description'])
      expect(words).not.toContain(added)
    expect([...files.keys()].some((path) => /sitemap|share|favicon/.test(path))).toBe(false)
  })
})

test('what was prepared is there again when the document is opened', async () => {
  initCodec()
  const graph = site()
  const files = await writeKalkaFolder(graph)
  const { buffer } = await exportFigFile(graph)
  const opened = [
    readKalkaFolder(new Map(files.map(({ path, content }) => [path, content]))),
    await parseFigFile(buffer as ArrayBuffer)
  ]
  for (const read of opened) {
    const layers = [...read.getAllNodes()]
    const named = (name: string) => layers.filter((layer) => layer.name === name)
    const [logo] = named('Logo')
    expect(siteDetails(read)).toEqual({ ...SITE, icon: logo.id })
    expect(named('Home').map(pageDetails)).toEqual([HOME])
    expect(imageDescription(logo)).toBe('The logo')
  }
})
