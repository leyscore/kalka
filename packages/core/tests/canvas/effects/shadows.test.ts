import { describe, expect, test } from 'bun:test'

import {
  effect,
  GREEN,
  INK,
  line,
  RED,
  solid,
  withStage,
  type Drawing
} from '#core-tests/helpers/canvas/stage'

import type { Effect, NodeType, SceneNode } from '@kalka/scene-graph'

const BOX = { x: 30, y: 30, width: 40, height: 40 }

function drawn(
  type: NodeType,
  effects: Effect[],
  props: Partial<SceneNode> = {},
  child?: Partial<SceneNode>
): Promise<Drawing> {
  return withStage(async (stage) => {
    if (type === 'TEXT') await stage.renderer.loadFonts()
    const node = stage.add(type, { ...BOX, fills: [solid(RED)], effects, ...props })
    if (child) stage.add('RECTANGLE', child, node.id)
    return stage.draw()
  })
}

describe('drop shadows', () => {
  test('fall behind the layer, moved by their offset', async () => {
    const drawing = await drawn('RECTANGLE', [effect('DROP_SHADOW', { offset: { x: 10, y: 20 } })])
    expect(drawing.inkBox()).toEqual([30, 30, 80, 90])
    expect(drawing.at(50, 60)).toEqual([255, 0, 0, 255])
    expect(drawing.at(75, 80)).toEqual([0, 0, 0, 255])
  })

  test('grow with their spread', async () => {
    const spread = await drawn('RECTANGLE', [effect('DROP_SHADOW', { spread: 6 })])
    expect(spread.inkBox()).toEqual([24, 24, 76, 76])
    const round = await drawn('RECTANGLE', [effect('DROP_SHADOW', { spread: 6 })], {
      cornerRadius: 10
    })
    expect(round.inkBox()).toEqual([24, 24, 76, 76])
    expect(round.alpha(25, 25)).toBe(0)
  })

  test('blur over the radius', async () => {
    const drawing = await drawn('RECTANGLE', [effect('DROP_SHADOW', { radius: 10 })])
    const fading = [28, 26, 24].map((x) => drawing.alpha(x, 50))
    expect(fading).toEqual([...fading].sort((a, b) => b - a))
    expect(fading[0]).toBeGreaterThan(fading[2])
    expect(drawing.alpha(5, 50)).toBe(0)
  })

  test("follow a star's or a polygon's outline rather than its box", async () => {
    for (const type of ['STAR', 'POLYGON'] as const) {
      const shadow = effect('DROP_SHADOW', { offset: { x: 0, y: 30 }, spread: 2 })
      const drawing = await drawn(type, [shadow])
      expect(drawing.alpha(31, 61)).toBe(0)
      expect(drawing.count(([r, , , alpha]) => r === 0 && alpha === 255)).toBeGreaterThan(50)
    }
  })

  test('come from the stroke of a layer without fills', async () => {
    const blob = new Uint8Array(1 + 4 * 9)
    const view = new DataView(blob.buffer)
    // A bar along the layer's top edge, as a file saves a stroke's outline.
    const bar = [
      [0, 0],
      [40, 0],
      [40, 4],
      [0, 4]
    ]
    for (const [index, [x, y]] of bar.entries()) {
      blob[index * 9] = index === 0 ? 1 : 2
      view.setFloat32(index * 9 + 1, x, true)
      view.setFloat32(index * 9 + 5, y, true)
    }
    const drawing = await drawn(
      'RECTANGLE',
      [effect('DROP_SHADOW', { offset: { x: 0, y: 20 }, showShadowBehindNode: true })],
      {
        fills: [],
        strokes: [line(RED, 4, { align: 'INSIDE' })],
        strokeGeometry: [{ windingRule: 'NONZERO', commandsBlob: blob }]
      }
    )
    expect(drawing.at(50, 52)).toEqual([0, 0, 0, 255])
    expect(drawing.alpha(50, 60)).toBe(0)
  })

  test('stay out from under an empty layer that hides them', async () => {
    const hidden = effect('DROP_SHADOW', { spread: 5, showShadowBehindNode: false })
    const drawing = await drawn('FRAME', [hidden], { fills: [] })
    expect(drawing.alpha(50, 50)).toBe(0)
    expect(drawing.at(27, 50)).toEqual([0, 0, 0, 255])
  })

  test('blend with what is behind them', async () => {
    await withStage((stage) => {
      stage.add('RECTANGLE', { width: 100, height: 100, fills: [solid(RED)] })
      const effects = [
        effect('DROP_SHADOW', { color: GREEN, offset: { x: 30, y: 0 }, blendMode: 'SCREEN' })
      ]
      stage.add('RECTANGLE', { ...BOX, fills: [solid(INK)], effects })
      expect(stage.draw().at(85, 50)).toEqual([255, 255, 0, 255])
    })
  })

  test('of an empty container come from its child, turned as the child is', async () => {
    const drawing = await drawn(
      'FRAME',
      [effect('DROP_SHADOW', { offset: { x: 0, y: 30 } })],
      { fills: [], clipsContent: false },
      { x: 0, y: 15, width: 40, height: 10, rotation: 90, fills: [solid(RED)] }
    )
    // The child stands upright, and so does its shadow, below the frame's middle.
    expect(drawing.at(50, 85)).toEqual([0, 0, 0, 255])
    expect(drawing.alpha(35, 80)).toBe(0)
  })
})

describe('inner shadows', () => {
  test('fall inside the edges they are moved away from', async () => {
    const inner = effect('INNER_SHADOW', { offset: { x: 8, y: 0 } })
    const drawing = await drawn('RECTANGLE', [inner])
    expect(drawing.inkBox()).toEqual([30, 30, 70, 70])
    expect(drawing.at(33, 50)).toEqual([0, 0, 0, 255])
    expect(drawing.at(60, 50)).toEqual([255, 0, 0, 255])
  })

  test('close in with their spread, along rounded corners too', async () => {
    for (const cornerRadius of [0, 10]) {
      const spread = [effect('INNER_SHADOW', { spread: 6 })]
      const drawing = await drawn('RECTANGLE', spread, { cornerRadius })
      expect(drawing.at(33, 50)).toEqual([0, 0, 0, 255])
      expect(drawing.at(50, 67)).toEqual([0, 0, 0, 255])
      expect(drawing.at(50, 50)).toEqual([255, 0, 0, 255])
    }
  })

  test('cover the whole layer when moved out of it', async () => {
    const drawing = await drawn('RECTANGLE', [effect('INNER_SHADOW', { offset: { x: 200, y: 0 } })])
    expect(drawing.count(([r, , , alpha]) => r === 0 && alpha === 255)).toBe(1600)
  })

  test('stay inside a polygon', async () => {
    const plain = await drawn('POLYGON', [])
    const shaded = await drawn('POLYGON', [effect('INNER_SHADOW', { spread: 3 })])
    const dark = (drawing: Drawing) => drawing.count(([r, , , a]) => a === 255 && r === 0)
    expect(shaded.inkBox()).toEqual(plain.inkBox())
    expect(dark(plain)).toBe(0)
    expect(dark(shaded)).toBeGreaterThan(50)
  })

  test('are drawn over strokes', async () => {
    const strokes = [line(GREEN, 6, { align: 'INSIDE' })]
    const drawing = await drawn('RECTANGLE', [effect('INNER_SHADOW', { spread: 3 })], { strokes })
    expect(drawing.at(31, 50)).toEqual([0, 0, 0, 255])
    expect(drawing.at(34, 50)).toEqual([0, 255, 0, 255])
  })
})

describe('text', () => {
  const text = { text: 'HI', fontSize: 40, x: 10, width: 60, height: 50 }

  test('casts the shadow of its letters, not of its box', async () => {
    const plain = await drawn('TEXT', [], text)
    const shadow = effect('DROP_SHADOW', { offset: { x: 5, y: 0 } })
    const shaded = await drawn('TEXT', [shadow], text)
    const [left, top, right, bottom] = plain.inkBox()
    expect(shaded.inkBox()).toEqual([left, top, right + 5, bottom])
    expect(shaded.count(([, , , alpha]) => alpha > 128)).toBeLessThan(1500)
  })

  test('is shaded inside its letters only', async () => {
    const plain = await drawn('TEXT', [], text)
    const shaded = await drawn('TEXT', [effect('INNER_SHADOW', { offset: { x: 2, y: 0 } })], text)
    expect(shaded.inkBox(1)).toEqual(plain.inkBox(1))
    expect(plain.count(([r, , , alpha]) => alpha === 255 && r < 10)).toBe(0)
    expect(shaded.count(([r, , , alpha]) => alpha === 255 && r < 10)).toBeGreaterThan(20)
  })

  test('without fills casts a solid shadow', async () => {
    const shadow = effect('DROP_SHADOW', { color: GREEN, offset: { x: 5, y: 0 } })
    const drawing = await drawn('TEXT', [shadow], { ...text, fills: [] })
    expect(drawing.count((rgba) => rgba[1] === 255 && rgba[3] === 255)).toBeGreaterThan(50)
  })
})
