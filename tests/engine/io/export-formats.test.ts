import { describe, expect, test } from 'bun:test'

import { BUILTIN_IO_FORMATS, IORegistry } from '@kalka/core/io'
import { EXPORT_FORMAT_IDS, isExportFormatId, SceneGraph } from '@kalka/scene-graph'

const io = new IORegistry(BUILTIN_IO_FORMATS)

describe('export setting formats', () => {
  test('every persisted export format is a node-exportable IO adapter', () => {
    const nodeExportIds = new Set(io.listExportFormats('node').map((format) => format.id))
    for (const id of EXPORT_FORMAT_IDS) expect(nodeExportIds.has(id)).toBe(true)
  })

  test('recognizes only persisted export formats', () => {
    expect(isExportFormatId('pptx')).toBe(true)
    expect(isExportFormatId('fig')).toBe(false)
    expect(isExportFormatId('PNG')).toBe(false)
  })
})

describe('exporting nothing', () => {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const emptyPage = { graph, target: { scope: 'page' as const, pageId: page.id } }

  test('an empty page is an empty HTML file', async () => {
    const { data, mimeType, encoding } = await io.exportContent('html', emptyPage)
    expect({ data, mimeType, encoding }).toEqual({
      data: '',
      mimeType: 'text/html',
      encoding: 'utf8'
    })
  })

  test('other formats say that there is nothing to export', async () => {
    for (const format of ['svg', 'png', 'pdf', 'tailwind-jsx'])
      await expect(io.exportContent(format, emptyPage)).rejects.toThrow('Nothing to export')
  })
})
