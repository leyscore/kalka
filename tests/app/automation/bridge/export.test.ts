import { describe, expect, test } from 'bun:test'

import { toUint8Array } from 'js-base64'

import type { Fill, SceneNode } from '@kalka/scene-graph'

import { OpenDocument, openHalfLoaded, standInBrowser } from '#tests/helpers/automation'

standInBrowser()

const RED: Fill = { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
const red = (width: number, height: number): Partial<SceneNode> => ({ width, height, fills: [RED] })

/** The size of an exported PNG, as its header gives it. */
function sizeOf({ base64 }: { base64?: string }) {
  if (!base64) throw new Error('The answer holds no image')
  const { buffer, byteOffset } = toUint8Array(base64)
  const header = new DataView(buffer, byteOffset)
  return [header.getUint32(16), header.getUint32(20)]
}

/** A document that shows a selected 10 by 10 frame, with this one on another page. */
function besides(look: Partial<SceneNode>) {
  const doc = new OpenDocument()
  doc.store.select([doc.draw('FRAME', red(10, 10))])
  const other = doc.graph.addPage('Other').id
  return { doc, other, frame: doc.draw('FRAME', { inside: other, ...look }) }
}

const exportPage = async (doc: OpenDocument, page: string) =>
  (await doc.ask<{ base64?: string }>('export', { scope: 'page', format: 'png', page_id: page }))
    .result

describe('an export of a page that is not on screen', () => {
  test('draws one of its layers', async () => {
    const { doc, frame } = besides(red(40, 30))
    const shown = doc.page
    // No canvas has loaded CanvasKit yet: the export does.
    expect(doc.store.renderer ?? null).toBeNull()
    expect(sizeOf(await doc.tool('export_image', { ids: [frame] }))).toEqual([40, 30])
    expect(doc.store.renderer).not.toBeNull()
    expect(doc.page).toBe(shown)
  })

  test('draws all its layers, not the selection on screen', async () => {
    const { doc, other } = besides(red(60, 25))
    const shown = doc.page
    expect(sizeOf(await doc.tool('export_image', {}, other))).toEqual([60, 25])
    expect(sizeOf(await exportPage(doc, other))).toEqual([60, 25])
    expect(doc.page).toBe(shown)
  })

  test('loads them first', async () => {
    const { doc, second } = await openHalfLoaded(red(70, 35))
    const shown = doc.page
    expect(sizeOf(await exportPage(doc, second))).toEqual([70, 35])
    expect(doc.page).toBe(shown)
  })

  test('loads them first for JSX too', async () => {
    const { doc, second } = await openHalfLoaded({ name: 'Second frame' })
    const { result } = await doc.ask('export_jsx', { page_id: second })
    expect(result.jsx).toContain('Second frame')
  })

  test('lays them out first', async () => {
    // The row hugs a child of 80 px and clips it, but still says 10.
    const { doc, other, frame } = besides({
      ...red(10, 20),
      clipsContent: true,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    doc.draw('FRAME', { inside: frame, ...red(80, 20) })
    expect(sizeOf(await exportPage(doc, other))).toEqual([80, 20])
  })
})
