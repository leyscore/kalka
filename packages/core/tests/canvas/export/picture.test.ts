import { describe, expect, test } from 'bun:test'

import { box, exported } from '#core-tests/helpers/canvas/exported'
import { effect, GREEN, INK, line, RED, solid, withStage } from '#core-tests/helpers/canvas/stage'

import { getWorldMatrix, SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { prepareSelectionRenderGraph } from '#core/io/formats/raster/selection'
import { extractExportGraph } from '#core/io/subgraph'

describe('a layer taken out of its page to be exported', () => {
  /** Where the layer is on the page, before and after it is taken out. */
  function places(graph: SceneGraph, layer: SceneNode) {
    const nodeIds = [layer.id]
    const { graph: alone, pageId } = extractExportGraph(graph, { scope: 'selection', nodeIds })
    if (!pageId) throw new Error('No page to export')
    prepareSelectionRenderGraph(graph, { graph: alone, pageId }, nodeIds)
    const copy = alone.getNode(layer.id)
    if (!copy) throw new Error('The layer was left out')
    return [getWorldMatrix(layer, graph), getWorldMatrix(copy, alone)].map((matrix) =>
      matrix.map((value) => Math.round(value * 1e6) / 1e6 + 0)
    )
  }

  const turned = { x: 70, y: 45, width: 60, height: 30, rotation: 90, flipX: true }

  test.each([
    ['on the page', null],
    ['in a turned and mirrored frame', { ...turned, x: 210, rotation: -90 }]
  ])('stays where it was when it is %s', (_, around) => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const parent = around ? graph.createNode('FRAME', page, around).id : page
    const [before, after] = places(graph, graph.createNode('FRAME', parent, turned))
    expect(after).toEqual(before)
  })
})

describe('an exported picture', () => {
  test('has the layer and what is in it, not what is behind it', async () => {
    await withStage((stage) => {
      const section = stage.add('SECTION', {
        x: 15,
        y: 25,
        width: 80,
        height: 70,
        fills: [solid(GREEN)]
      })
      const card = stage.add(
        'COMPONENT',
        { x: 9, y: 9, width: 20, height: 12, fills: [] },
        section.id
      )
      stage.add('RECTANGLE', { x: 8, y: 4, width: 6, height: 4, fills: [solid(RED)] }, card.id)
      const { width, height, drawing } = exported(stage, [card])
      expect([width, height]).toEqual([20, 12])
      expect(drawing.inkBox(1)).toEqual([8, 4, 14, 8])
      expect(drawing.at(10, 6)).toEqual([255, 0, 0, 255])
    })
  })

  test('does not blur in the layers beside it', async () => {
    await withStage((stage) => {
      const size = { width: 30, height: 30 }
      stage.add('RECTANGLE', { ...size, fills: [solid(RED)] })
      const frame = stage.add('FRAME', { ...size, x: 15, fills: [] })
      const glass = {
        ...size,
        x: -15,
        fills: [],
        effects: [effect('BACKGROUND_BLUR', { radius: 5 })]
      }
      stage.add('RECTANGLE', glass, frame.id)
      const { drawing } = exported(stage, [frame])
      expect(drawing.count(([r, , , a]) => r > 128 && a > 128)).toBe(0)
    })
  })

  test('is trimmed to its ink, but for an edge a pixel wide', async () => {
    await withStage((stage) => {
      const size = { width: 30, height: 20, fills: [solid(INK)] }
      const filling = (commandsBlob: Uint8Array) =>
        stage.add('VECTOR', { ...size, fillGeometry: [{ windingRule: 'NONZERO', commandsBlob }] })
      const trimmed = (layer: SceneNode) => {
        const { width, height } = exported(stage, [layer], { trimTransparent: true })
        return [width, height]
      }
      expect(trimmed(filling(box(1, 1, 29, 19)))).toEqual([30, 20])
      expect(trimmed(filling(box(4, 6, 14, 12)))).toEqual([10, 6])
    })
  })

  test('of a text loses the room around its letters when trimmed', async () => {
    await withStage(async (stage) => {
      await stage.renderer.loadFonts()
      const words = { text: 'Open late', fontSize: 25, lineHeight: 44, fills: [solid(INK)] }
      const text = stage.add('TEXT', { ...words, width: 160, height: 44 })
      const whole = exported(stage, [text])
      const trimmed = exported(stage, [text], { trimTransparent: true })
      expect([whole.width, whole.height]).toEqual([160, 44])
      expect(trimmed.width).toBeWithin(60, 159)
      expect(trimmed.height).toBeWithin(15, 40)
    })
  })

  test('has a line turned about where it starts', async () => {
    await withStage((stage) => {
      const frame = stage.add('FRAME', { width: 50, height: 50, fills: [] })
      const across = { x: 12, y: 16, width: 30, height: 0, rotation: 90, strokes: [line(INK, 2)] }
      stage.add('LINE', across, frame.id)
      expect(exported(stage, [frame]).drawing.inkBox()).toEqual([11, 16, 13, 46])
    })
  })
})
