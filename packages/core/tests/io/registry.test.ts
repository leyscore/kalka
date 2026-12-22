import { describe, expect, test } from 'bun:test'

import { INK, solid } from '#core-tests/helpers/canvas/stage'

import { EXPORT_FORMAT_IDS, isExportFormatId, SceneGraph } from '@kalka/scene-graph'

import { BUILTIN_IO_FORMATS, IORegistry } from '#core/io'

const io = new IORegistry(BUILTIN_IO_FORMATS)

/** A column with a word and a photo in it, on a page of its own. */
function poster() {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const column = graph.createNode('FRAME', page.id, {
    width: 240,
    height: 160,
    layoutMode: 'VERTICAL'
  })
  graph.createNode('TEXT', column.id, { text: 'Tonight' })
  // The signature of a PNG is all an export reads of it.
  graph.images.set('photo', Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))
  const photo = { ...solid(INK), type: 'IMAGE' as const, imageHash: 'photo' }
  graph.createNode('RECTANGLE', column.id, { width: 90, height: 60, fills: [photo] })
  return { graph, page, column }
}

describe('the formats a layer can be set to export to', () => {
  test('all have an exporter for one layer', () => {
    const exporters = io.listExportFormats('node').map(({ id }) => id)
    expect(exporters).toEqual(expect.arrayContaining([...EXPORT_FORMAT_IDS]))
  })

  test('are told from other formats and other spellings', () => {
    expect(EXPORT_FORMAT_IDS.every(isExportFormatId)).toBe(true)
    expect(['pptx', 'fig', 'PNG', ''].filter(isExportFormatId)).toEqual(['pptx'])
  })
})

describe('HTML', () => {
  test('of one layer is a fragment with the layer’s size', async () => {
    const { graph, column } = poster()
    const target = { scope: 'node', nodeId: column.id } as const
    const file = await io.exportContent('html', { graph, target })
    expect([file.format, file.extension, file.mimeType]).toEqual(['html', 'html', 'text/html'])
    expect(file.data).toMatch(/width: 240px.*Tonight/s)
  })

  test.each([
    ['in a folder', 'site/poster.html'],
    ['with a Windows path', String.raw`C:\site\poster.html`]
  ])('for a file %s has its images in a folder beside it', async (_, fileName) => {
    const { graph, page } = poster()
    const file = await io.exportContent(
      'html',
      { graph, target: { scope: 'page', pageId: page.id }, fileName },
      { html: 'standalone', assets: 'external' }
    )
    const paths = file.assets?.map(({ path }) => path) ?? []
    expect(paths).not.toBeEmpty()
    for (const path of paths) {
      expect(path).toStartWith('poster.assets/')
      expect(file.data).toContain(path)
    }
  })
})

describe('JSX with Tailwind classes', () => {
  test('is a format for pages and for selections', async () => {
    expect(io.listExportFormats('page').map(({ id }) => id)).toContain('tailwind-jsx')
    const { graph, column } = poster()
    const target = { scope: 'selection' as const, nodeIds: [column.id] }
    const file = await io.exportContent('tailwind-jsx', { graph, target })
    expect([file.format, file.extension]).toEqual(['tailwind-jsx', 'jsx'])
    expect(file.data).toMatch(/^<div className="flex flex-col/)
  })
})

describe('an empty page', () => {
  const exportEmpty = (format: string) => {
    const graph = new SceneGraph()
    const target = { scope: 'page', pageId: graph.getPages()[0].id } as const
    return io.exportContent(format, { graph, target })
  }

  test('is an empty HTML file', async () => {
    expect(await exportEmpty('html')).toMatchObject({
      data: '',
      mimeType: 'text/html',
      encoding: 'utf8'
    })
  })

  test.each(['svg', 'png', 'pdf', 'tailwind-jsx'])('is refused as %s', async (format) => {
    await expect(exportEmpty(format)).rejects.toThrow('Nothing to export')
  })
})
