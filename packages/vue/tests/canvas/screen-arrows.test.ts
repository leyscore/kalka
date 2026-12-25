import { describe, expect, test } from 'bun:test'

import { linkedWith, SceneGraph, screenArrowChanges, screenArrows } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

import { arrowLabelAt, arrowLineAt } from '#vue/canvas/screen-arrows/hit'
import { placeScreenArrows } from '#vue/canvas/screen-arrows/place'
import { arrowRoute } from '#vue/canvas/screen-arrows/route'
import { screenArrowsLayer } from '#vue/canvas/svg-overlay/layers/screen-arrows'
import type { OverlayContext } from '#vue/canvas/svg-overlay/layers/selection'

const screen = (x: number, y: number, width = 400, height = 600): Rect => ({ x, y, width, height })

describe('the way of an arrow', () => {
  test('is straight between two screens side by side', () => {
    const [left, right] = [screen(0, 0), screen(600, 0)]
    expect(arrowRoute(left, right, [left, right]).points).toEqual([
      { x: 400, y: 300 },
      { x: 600, y: 300 }
    ])
    expect(arrowRoute(right, left, [left, right]).points).toEqual([
      { x: 600, y: 300 },
      { x: 400, y: 300 }
    ])
  })

  test('goes down one level of a site map and across, with right angles', () => {
    const [home, child] = [screen(600, 0), screen(0, 800)]
    expect(arrowRoute(home, child, [home, child]).points).toEqual([
      { x: 800, y: 600 },
      { x: 800, y: 700 },
      { x: 200, y: 700 },
      { x: 200, y: 800 }
    ])
  })

  test('goes around the screens between two others', () => {
    const row = [screen(0, 0), screen(600, -100), screen(1200, 0)]
    const { points } = arrowRoute(row[0], row[2], row)
    expect(points[0]).toEqual({ x: 200, y: 0 })
    expect(points[1].y).toBeLessThan(-100)
    expect(points.at(-1)).toEqual({ x: 1400, y: 0 })
  })

  test('goes below the last level of a site map, clear of the arrows that reach it', () => {
    const home = screen(600, -900)
    const row = [screen(0, 0), screen(600, 0), screen(1200, 0)]
    const { points } = arrowRoute(row[0], row[2], [home, ...row])
    expect(points[0]).toEqual({ x: 200, y: 600 })
    expect(points[1].y).toBeGreaterThan(600)
  })

  test('still links screens that overlap', () => {
    const [a, b] = [screen(0, 0), screen(100, 50)]
    expect(arrowRoute(a, b, [a, b]).points.length).toBeGreaterThan(1)
  })
})

function linked() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = (name: string, x: number) =>
    graph.createNode('FRAME', page, { name, x, width: 400, height: 600 }).id
  const home = frame('Home', 0)
  const pricing = frame('Pricing', 600)
  const arrows = linkedWith([], { from: home, to: pricing, label: 'See prices' })
  graph.updateNode(page, screenArrowChanges(graph, page, arrows))
  const context: OverlayContext = {
    graph,
    view: { panX: 0, panY: 0, zoom: 1 },
    overlays: {},
    selectedIds: new Set(),
    measureText: (text, fontSize) => text.length * fontSize * 0.5
  }
  return { graph, page, home, pricing, context }
}

describe('arrows on the canvas', () => {
  test('show with their label, and hide with the option', () => {
    const { page, context } = linked()
    const shown = screenArrowsLayer(context, page)
    expect(shown).toContainEqual(expect.objectContaining({ type: 'text', text: 'See prices' }))
    const hidden = { ...context, overlays: { showScreenArrows: false } }
    expect(screenArrowsLayer(hidden, page)).toEqual([])
  })

  test('follow a screen that moves, and go with one that is hidden', () => {
    const { graph, page, pricing, context } = linked()
    graph.updateNode(pricing, { x: 900 })
    expect(placeScreenArrows(context, page)[0].points.at(-1)).toEqual({ x: 900, y: 300 })
    graph.updateNode(pricing, { visible: false })
    expect(placeScreenArrows(context, page)).toEqual([])
  })

  test('two screens that lead to each other have their arrows apart', () => {
    const { graph, page, home, pricing, context } = linked()
    const both = linkedWith(screenArrows(graph, page), { from: pricing, to: home })
    graph.updateNode(page, screenArrowChanges(graph, page, both))
    const [go, back] = placeScreenArrows(context, page)
    expect(go.points[0].y).not.toBe(back.points[0].y)
  })

  test('are taken by their label or their line, but not at the edge of a screen', () => {
    const { page, context } = linked()
    const placed = placeScreenArrows(context, page)
    expect(arrowLabelAt(placed, { x: 500, y: 300 })).toBe(placed[0])
    expect(arrowLabelAt(placed, { x: 500, y: 330 })).toBeUndefined()
    expect(arrowLineAt(placed, { x: 430, y: 303 })).toBe(placed[0])
    expect(arrowLineAt(placed, { x: 402, y: 300 })).toBeUndefined()
    expect(arrowLineAt(placed, { x: 430, y: 330 })).toBeUndefined()
  })

  test('show the one being dragged, to the screen it would reach', () => {
    const { page, home, pricing, context } = linked()
    const drag = { sourceId: home, targetId: pricing, x: 700, y: 100 }
    const dragging = { ...context, overlays: { screenArrowDrag: drag } }
    const added = screenArrowsLayer(dragging, page).length - screenArrowsLayer(context, page).length
    expect(added).toBeGreaterThan(1)
  })
})
