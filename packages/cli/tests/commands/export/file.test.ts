import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { openTerminal } from '#cli-tests/helpers/terminal'
import { unzipSync } from 'fflate'
import { toUint8Array } from 'js-base64'

import type { Fill, SceneGraph } from '@kalka/scene-graph'
import { computeImageHash } from '@kalka/scene-graph/images'

setDefaultTimeout(60_000)

/** A 1 × 1 PNG. */
const PIXEL = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
const PIXEL_HASH = computeImageHash(PIXEL)

const kalka = openTerminal()

const paint = (rest: Partial<Fill>): Fill => ({
  type: 'SOLID',
  color: { r: 1, g: 1, b: 1, a: 1 },
  opacity: 1,
  visible: true,
  ...rest
})

/** A slide on each of two pages: a card that lays its layers out in a row, and a plain one. */
function drawSlides(graph: SceneGraph, first: string) {
  const slide = { width: 1280, height: 720 }
  const one = graph.createNode('FRAME', first, { name: 'First slide', ...slide })
  graph.createNode('RECTANGLE', one.id, {
    name: 'Export Card',
    width: 160,
    height: 80,
    layoutMode: 'HORIZONTAL',
    itemSpacing: 8,
    paddingLeft: 16,
    paddingRight: 16,
    paddingTop: 16,
    paddingBottom: 16,
    fills: [paint({})]
  })
  const two = graph.createNode('FRAME', graph.addPage('Second Page').id, {
    name: 'Second slide',
    ...slide
  })
  graph.createNode('RECTANGLE', two.id, { name: 'Second Card', width: 120, height: 60 })
}

function drawPhoto(graph: SceneGraph, page: string) {
  graph.images.set(PIXEL_HASH, PIXEL)
  const fills = [paint({ type: 'IMAGE', imageHash: PIXEL_HASH, imageScaleMode: 'FILL' })]
  graph.createNode('RECTANGLE', page, { name: 'Photo', width: 40, height: 40, fills })
}

/** Exports a drawing to `card.<format>` with these options, and returns what is printed. */
async function exportAs(format: string, options: string[] = [], draw = drawSlides) {
  const file = await kalka.document('document.fig', draw)
  return kalka.print(['export', file, '--format', format, ...options, '--output', `card.${format}`])
}

async function exportHTML(options: string[], draw = drawSlides): Promise<string> {
  await exportAs('html', options, draw)
  const html = await kalka.text('card.html')
  // What the editor keeps for itself stays out of the files.
  expect(html).not.toContain('data-kalka')
  return html
}

describe('kalka export of a whole document', () => {
  test('writes every page to a .fig', async () => {
    expect(await exportAs('fig')).toContain('Target: whole document')
    const pages = (await kalka.read('card.fig')).getPages()
    expect(pages).toHaveLength(2)
    expect(pages[1].name).toBe('Second Page')
  })

  test('writes one page to a .fig when it is named', async () => {
    await exportAs('fig', ['--page', 'Second Page'])
    const pages = (await kalka.read('card.fig')).getPages()
    expect(pages.map(({ name }) => name)).toEqual(['Second Page'])
  })

  test('warns about what Figma does not show', async () => {
    const file = await kalka.document('nav.fig', (graph, page) => {
      graph.createNode('FRAME', page, { name: 'Menu', htmlTag: 'nav' })
    })
    const { exitCode, stderr } = await kalka.run(['export', file, '-f', 'fig', '-o', 'out.fig'])
    expect(exitCode).toBe(0)
    expect(stderr).toContain('Figma will not show HTML element tags (1 use)')
  })

  test('writes the slides of every page to a .pptx', async () => {
    expect(await exportAs('pptx')).toContain('Target: whole document')
    const parts = Object.keys(unzipSync(await kalka.bytes('card.pptx')))
    const slides = parts.filter((part) => /^ppt\/slides\/slide\d+\.xml$/.test(part))
    expect(slides.sort()).toEqual(['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml'])
  })
})

describe('kalka export to code', () => {
  test('writes HTML with its styles inline', async () => {
    const html = await exportHTML([])
    expect(html).toContain('style=')
    expect(html).toContain('display: flex')
  })

  test('writes HTML with Tailwind classes instead', async () => {
    const html = await exportHTML(['--css', 'tailwind'])
    expect(html).toMatch(/class="[^"]*\bflex\b/)
    expect(html).not.toContain('style=')
  })

  test('writes the JSX of the first page with Tailwind classes', async () => {
    await exportAs('jsx', ['--style', 'tailwind'])
    const jsx = await kalka.text('card.jsx')
    expect(jsx).toStartWith('<div className="relative ')
    expect(jsx).toContain('<div className="flex absolute top-0 left-0 p-4 items-start gap-2')
    expect(jsx).not.toContain('Second Card')
  })
})

describe('kalka export to a page of its own', () => {
  const standalone = ['--html', 'standalone']
  const tailwind = [...standalone, '--css', 'tailwind']

  test('is indented, and flows from its single layer', async () => {
    const html = await exportHTML(standalone)
    expect(html).toStartWith('<!doctype html>\n<html>\n  <head>')
    // Only what sits in a free layout is placed.
    expect(html).not.toContain('.kalka-canvas')
    expect(html).not.toContain('@tailwindcss/browser@4')
  })

  test('can link its base styles', async () => {
    const html = await exportHTML([...standalone, '--reset', 'file'])
    expect(html).toContain('<link rel="stylesheet" href="card.assets/reset.css">')
    expect(html).not.toContain('box-sizing')
    expect(await kalka.text('card.assets/reset.css')).toContain('  box-sizing: border-box;')
  })

  test('holds the CSS of its Tailwind classes, not the compiler', async () => {
    const html = await exportHTML([...tailwind, '--assets', 'inline'])
    for (const part of ['<!doctype html>', '<style>', 'class="', '.flex'])
      expect(html).toContain(part)
    expect(html).not.toContain('@tailwindcss/browser@4')
  })

  test('can link that CSS', async () => {
    const html = await exportHTML([...tailwind, '--assets', 'external'])
    expect(html).toContain('<link rel="stylesheet" href="card.assets/kalka.css">')
    expect(html).not.toContain('<style>')
    const css = await kalka.text('card.assets/kalka.css')
    expect(css).toContain('.flex')
    expect(css).not.toContain('.op-')
  })
})

describe('the images of an HTML export', () => {
  test('are files next to it', async () => {
    const html = await exportHTML([], drawPhoto)
    expect(html).toContain(`src="card.assets/images/${PIXEL_HASH}.png"`)
    expect(html).not.toContain('data:image/png;base64')
    expect(await kalka.bytes(`card.assets/images/${PIXEL_HASH}.png`)).toEqual(PIXEL)
  })

  test('are inside it with --assets inline', async () => {
    expect(await exportHTML(['--assets', 'inline'], drawPhoto)).toContain(
      'src="data:image/png;base64,'
    )
    expect(await kalka.list()).toEqual(['card.html', 'document.fig'])
  })
})

describe('export to a project of a framework', () => {
  test('writes the project of the whole document in a folder', async () => {
    await kalka.document('deck.fig', drawSlides)
    await kalka.print(['export', 'deck.fig', '-f', 'astro', '--fonts', 'none'])
    expect(await kalka.list('deck-astro/src/pages')).toEqual(['index.astro', 'second-slide.astro'])
    expect(JSON.parse(await kalka.text('deck-astro/package.json')).name).toBe('deck')
  })

  test('or its theme for Shopify', async () => {
    await kalka.document('deck.fig', drawSlides)
    await kalka.print(['export', 'deck.fig', '-f', 'shopify', '--fonts', 'none'])
    expect(await kalka.list('deck-shopify/layout')).toEqual(['theme.liquid'])
  })

  test('writes a WordPress theme the same way', async () => {
    await kalka.document('deck.fig', drawSlides)
    await kalka.print(['export', 'deck.fig', '-f', 'wordpress', '--fonts', 'none'])
    expect(await kalka.list('deck-wordpress/patterns')).toContain('page-second-slide.php')
    expect(await kalka.text('deck-wordpress/style.css')).toContain('Theme Name: Deck')
  })

  test('never writes over files without being told to', async () => {
    await kalka.document('deck.fig', drawSlides)
    await kalka.write('site/src/pages/index.astro', 'mine')
    const command = ['export', 'deck.fig', '-f', 'astro', '--fonts', 'none', '-o', 'site']
    expect(await kalka.refusal(command)).toContain('--overwrite')
    expect(await kalka.text('site/src/pages/index.astro')).toBe('mine')
    await kalka.print([...command, '--overwrite'])
    expect(await kalka.text('site/src/pages/index.astro')).not.toBe('mine')
  })

  test('writes a React project the same way', async () => {
    await kalka.document('deck.fig', drawSlides)
    await kalka.print(['export', 'deck.fig', '-f', 'react', '--fonts', 'none'])
    const routes = await kalka.list('deck-react/src/routes')
    expect(routes).toEqual(['__root.tsx', 'index.tsx', 'second-slide.tsx'])
  })

  test('writes one archive when the output is a .zip', async () => {
    await kalka.document('deck.fig', drawSlides)
    const page = ['--page', 'Second Page', '-o', 'site.zip']
    await kalka.print(['export', 'deck.fig', '-f', 'astro', '--fonts', 'none', ...page])
    const paths = Object.keys(unzipSync(await kalka.bytes('site.zip')))
    expect(paths.filter((path) => path.startsWith('src/pages/'))).toEqual(['src/pages/index.astro'])
  })
})
