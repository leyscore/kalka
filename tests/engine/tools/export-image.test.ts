import { describe, expect, test } from 'bun:test'

import type { FigmaAPI } from '@kalka/core/figma-api'

import { Workbench } from '#tests/helpers/workbench'

type RenderOptions = Parameters<NonNullable<FigmaAPI['exportImage']>>[1]

/** A frame, and a renderer that answers `image` and keeps what it was asked for. */
function studio(
  frame: { width?: number; height?: number; visible?: boolean },
  image: Uint8Array | null = new Uint8Array([1, 2, 3])
) {
  const bench = new Workbench()
  const id = bench.add('FRAME', frame)
  const rendered: RenderOptions[] = []
  bench.figma.exportImage = async (_ids, options) => {
    rendered.push(options)
    return image
  }
  const exportImage = (args: object = {}) =>
    bench.run<Promise<Record<string, unknown>>>('export_image', { ids: [id], ...args })
  return { id, rendered, exportImage }
}

describe('export_image', () => {
  test('shrinks an image whose longest edge is past the limit', async () => {
    const { rendered, exportImage } = studio({ width: 2560, height: 1600 })
    const { width, height, scale } = await exportImage({ format: 'PNG', scale: 2, maxEdge: 1280 })
    expect({ width, height, scale }).toEqual({ width: 1280, height: 800, scale: 0.5 })
    expect(rendered).toEqual([{ scale: 0.5, format: 'PNG' }])
  })

  test('does not enlarge one that is within it', async () => {
    const { rendered, exportImage } = studio({ width: 640, height: 400 })
    await exportImage({ scale: 1, maxEdge: 1280 })
    expect(rendered).toMatchObject([{ scale: 1 }])
  })

  test('names a layer that does not exist', async () => {
    const { id, exportImage } = studio({})
    expect(await exportImage({ ids: [id, '0:404'] })).toEqual({ error: 'Node "0:404" not found' })
  })

  test('does not render layers that are hidden', async () => {
    const { rendered, exportImage } = studio({ visible: false })
    expect(await exportImage()).toEqual({ error: 'No visible nodes to export' })
    expect(rendered).toEqual([])
  })

  test('says that the renderer gave nothing when it is not for want of layers', async () => {
    const { exportImage } = studio({ width: 40, height: 30 }, null)
    const error = 'The renderer returned no image for these nodes'
    expect(await exportImage()).toEqual({ error })
  })
})
