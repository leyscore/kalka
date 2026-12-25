import { describe, expect, test } from 'bun:test'

import { strFromU8, unzipSync } from 'fflate'
import { toUint8Array } from 'js-base64'

import { createEditor } from '@kalka/core/editor'
import { BUILTIN_IO_FORMATS, IORegistry } from '@kalka/core/io'
import { computeImageHash } from '@kalka/scene-graph/images'

import { createDocumentExportActions, type ExportOptions } from '@/app/document/export/create'

import { imagePaint } from '#tests/helpers/editor/paint'

/** A 1 × 1 PNG. */
const PIXEL = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
)
const HASH = computeImageHash(PIXEL)

interface Download {
  data: Uint8Array
  filename: string
  mime: string
}

/** Exports a photo layer as HTML and returns what the browser was handed to download. */
async function exportPhoto(options?: ExportOptions): Promise<Download[]> {
  const editor = createEditor()
  editor.graph.images.set(HASH, PIXEL)
  const photo = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
    name: 'Team photo',
    width: 40,
    height: 40,
    fills: [imagePaint(HASH, 'FILL')]
  })
  const downloads: Download[] = []
  const actions = createDocumentExportActions(editor, {
    io: new IORegistry(BUILTIN_IO_FORMATS),
    download: (data, filename, mime) => downloads.push({ data, filename, mime })
  })
  await actions.exportTargets([
    { target: { scope: 'node', nodeId: photo.id }, formatId: 'html', options }
  ])
  return downloads
}

describe('HTML export', () => {
  test('saves the page and the images it links as one zip', async () => {
    const [download] = await exportPhoto()
    expect(download.filename).toBe('Team photo.zip')
    expect(download.mime).toBe('application/zip')

    const entries = unzipSync(download.data)
    const image = `Team photo.assets/images/${HASH}.png`
    expect(Object.keys(entries).toSorted()).toEqual([
      image,
      'Team photo.assets/kalka.css',
      'Team photo.html'
    ])
    expect([...entries[image]]).toEqual([...PIXEL])
    const html = strFromU8(entries['Team photo.html'])
    expect(html).toStartWith('<!doctype html>')
    expect(html).toContain(`src="Team%20photo.assets/images/${HASH}.png"`)
    expect(html).not.toContain('data:image/')
  })

  test('saves one self-contained page when images are embedded', async () => {
    const [download] = await exportPhoto({ htmlImages: 'embedded' })
    expect(download.filename).toBe('Team photo.html')
    expect(strFromU8(download.data)).toContain('src="data:image/png;base64,')
  })
})

test.each([
  ['astro', ['src/pages/index.astro', 'src/pages/plans.astro']],
  ['react', ['src/routes/index.tsx', 'src/routes/plans.tsx']]
] as const)(
  'several frames exported to %s are one project, named after the document',
  async (formatId, pages) => {
    const editor = createEditor()
    const { currentPageId } = editor.state
    const frames = ['Home', 'Plans'].map((name) =>
      editor.graph.createNode('FRAME', currentPageId, { name, width: 1440, height: 900 })
    )
    editor.state.documentName = 'Nimbus'
    const downloads: Download[] = []
    const actions = createDocumentExportActions(editor, {
      io: new IORegistry(BUILTIN_IO_FORMATS),
      download: (data, filename, mime) => downloads.push({ data, filename, mime })
    })
    await actions.exportTargets(
      frames.map(({ id }) => ({ target: { scope: 'node', nodeId: id }, formatId }))
    )
    expect(downloads.map(({ filename }) => filename)).toEqual(['Nimbus.zip'])
    const entries = unzipSync(downloads[0].data)
    for (const page of pages) expect(Object.keys(entries)).toContain(page)
    expect(JSON.parse(strFromU8(entries['package.json'])).name).toBe('nimbus')
  }
)
