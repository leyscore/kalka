import { describe, expect, test } from 'bun:test'

import { exported } from '#core-tests/helpers/canvas/exported'
import { effect, solid as painted, withStage, type Drawing } from '#core-tests/helpers/canvas/stage'

import { SceneGraph } from '@kalka/scene-graph'

const solid = (grey: number) => painted({ r: grey, g: grey, b: grey, a: 1 })

/** A layer as its picture shows it, exported at its own size. */
const pictureOf = (graph: SceneGraph, layerId: string): Promise<Drawing> =>
  withStage(({ ck, renderer }) => {
    const layer = graph.getNode(layerId)
    if (!layer) throw new Error('No layer to export')
    const pageId = graph.getPages()[0].id
    return exported({ ck, renderer, graph, pageId }, [layer]).drawing
  })

/** A white frame with black vertical stripes 10 pixels wide. */
function stripes(graph: SceneGraph, parentId: string): void {
  for (let x = 0; x < 100; x += 20)
    graph.createNode('RECTANGLE', parentId, { x, y: 0, width: 10, height: 100, fills: [solid(0)] })
}

describe('raster export of the newer effects', () => {
  test('a progressive layer blur grows from its start point to its end point', async () => {
    const graph = new SceneGraph()
    const progressive = effect('LAYER_BLUR', {
      radius: 24,
      blurType: 'PROGRESSIVE',
      startRadius: 0,
      startOffset: { x: 0.5, y: 0 },
      endOffset: { x: 0.5, y: 1 }
    })
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 100,
      height: 100,
      fills: [solid(1)],
      effects: [progressive]
    })
    stripes(graph, frame.id)
    const image = await pictureOf(graph, frame.id)
    // Within a stripe, away from the frame's edges: black near the sharp start, grey near the
    // blurred end.
    expect(image.at(45, 4)[0]).toBeLessThan(40)
    expect(image.at(45, 50)[0]).toBeGreaterThan(image.at(45, 4)[0])
    expect(image.at(45, 92)[0]).toBeGreaterThan(60)
  })

  test('glass dispersion splits colours at its edges', async () => {
    const graph = new SceneGraph()
    const board = graph.createNode('FRAME', graph.getPages()[0].id, {
      width: 100,
      height: 100,
      fills: [solid(1)]
    })
    stripes(graph, board.id)
    const glass = effect('GLASS', {
      radius: 0,
      refraction: 1,
      depth: 20,
      dispersion: 1,
      lightIntensity: 0,
      lightAngle: -45
    })
    graph.createNode('FRAME', board.id, { width: 100, height: 100, fills: [], effects: [glass] })
    const image = await pictureOf(graph, board.id)
    let fringe = 0
    for (let y = 0; y < 100; y += 2) {
      for (let x = 0; x < 100; x++) {
        const [r, , b] = image.at(x, y)
        fringe = Math.max(fringe, Math.abs(r - b))
      }
    }
    expect(fringe).toBeGreaterThan(60)
  })

  test('a texture clipped to its shape stays inside the layer', async () => {
    const textured = async (clipToShape: boolean) => {
      const graph = new SceneGraph()
      const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
        width: 100,
        height: 100,
        fills: []
      })
      const texture = effect('TEXTURE', {
        radius: 12,
        noiseSize: 1,
        clipToShape
      })
      graph.createNode('RECTANGLE', frame.id, {
        x: 30,
        y: 30,
        width: 40,
        height: 40,
        fills: [solid(0)],
        effects: [texture]
      })
      const image = await pictureOf(graph, frame.id)
      let outside = 0
      for (let y = 0; y < 100; y++) {
        for (let x = 0; x < 100; x++) {
          const inside = x >= 30 && x < 70 && y >= 30 && y < 70
          if (!inside && image.alpha(x, y) > 0) outside++
        }
      }
      return outside
    }
    expect(await textured(true)).toBe(0)
    expect(await textured(false)).toBeGreaterThan(0)
  })

  test('a glass lights its rim as the canvas does', async () => {
    const lit = async (lightIntensity: number) => {
      const graph = new SceneGraph()
      const board = graph.createNode('FRAME', graph.getPages()[0].id, {
        width: 100,
        height: 100,
        fills: [solid(0)]
      })
      const glass = effect('GLASS', {
        refraction: 0,
        lightIntensity,
        lightAngle: -45
      })
      graph.createNode('FRAME', board.id, {
        x: 20,
        y: 20,
        width: 60,
        height: 60,
        fills: [],
        effects: [glass]
      })
      return pictureOf(graph, board.id)
    }
    const dark = await lit(0)
    const bright = await lit(1)
    // As the canvas's `box-shadow` insets: at -45° the bright rim runs along the bottom and
    // right edges, a fainter one along the top and left.
    expect(dark.at(50, 79)[0]).toBe(0)
    expect(bright.at(50, 79)[0]).toBeGreaterThan(120)
    expect(bright.at(79, 50)[0]).toBeGreaterThan(120)
    expect(bright.at(50, 20)[0]).toBeGreaterThan(20)
    expect(bright.at(50, 20)[0]).toBeLessThan(bright.at(50, 79)[0])
    expect(bright.at(50, 50)[0]).toBe(0)
  })
})
