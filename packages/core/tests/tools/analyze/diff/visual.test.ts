import { beforeAll, describe, expect, test } from 'bun:test'

import {
  createCanvasKitRasterCodec,
  headlessRenderNodes,
  initCanvasKit
} from '@kalka/core/io/formats/raster'

import { diffTool, menuDocument, solid } from './helpers'

let codec: ReturnType<typeof createCanvasKitRasterCodec>

beforeAll(async () => {
  codec = createCanvasKitRasterCodec(await initCanvasKit())
})

/** A menu that can be rendered, with a blue logo at 60, 20, and an identical copy of it. */
function renderedPair() {
  const { graph, figma, page, menu, logo } = menuDocument()
  figma.rasterCodec = codec
  figma.exportImage = (nodeIds, { pageId = page.id, ...image }) =>
    headlessRenderNodes({ graph, pageId, nodeIds }, image)
  graph.updateNode(logo.id, { x: 60, y: 20, width: 20, fills: solid(0, 0, 1) })
  const copy = graph.cloneTree(menu.id, page.id)
  if (!copy) throw new Error('The menu was not copied')
  graph.updateNode(copy.id, { x: 300 })
  const compare = (options: Record<string, unknown> = {}) =>
    diffTool('diff_visual').execute(figma, { from: menu.id, to: copy.id, ...options })
  return { graph, copy, copiedLogo: copy.childIds[0], compare }
}

describe('diff_visual', () => {
  test('finds no change in a copy placed elsewhere', async () => {
    const answer = await renderedPair().compare()
    const same = { changedPixels: 0, changedRatio: 0, changedBounds: null, sizeChanged: false }
    expect(answer).toMatchObject({ mimeType: 'image/png', ...same })
  })

  test('boxes the change in the source layer’s coordinates, at any scale', async () => {
    const { graph, copiedLogo, compare } = renderedPair()
    graph.updateNode(copiedLogo, { fills: solid(1, 0, 0) })
    expect(await compare({ scale: 2 })).toMatchObject({
      width: 400,
      height: 200,
      changedPixels: 40 * 40,
      changedRatio: 0.02,
      changedBounds: { x: 60, y: 20, width: 20, height: 20 }
    })
  })

  test('pads the smaller render when the sizes differ', async () => {
    const { graph, copy, compare } = renderedPair()
    graph.updateNode(copy.id, { width: 240 })
    expect(await compare()).toMatchObject({
      width: 240,
      sizeChanged: true,
      changedBounds: { x: 200, y: 0, width: 40, height: 100 }
    })
  })

  test('keeps to the edge limit image exports have', async () => {
    expect(await renderedPair().compare({ scale: 4, maxEdge: 64 })).toMatchObject({ width: 64 })
  })
})
