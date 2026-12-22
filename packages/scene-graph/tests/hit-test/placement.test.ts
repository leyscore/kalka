import { describe, expect, test } from 'bun:test'

import { at, box, frame, stage, type Sketch } from '#scene-graph-tests/helpers/stage'

/** A frame 200 by 100 at 100, 100, with a square of 40 near its top left corner. */
function card(fields: Sketch['fields'] = {}) {
  const s = stage(
    frame('card', { ...at(100, 100, 200, 100), ...fields }, box('icon', at(20, 20, 40))),
    frame('other', at(400, 100, 200, 100))
  )
  return {
    ...s,
    /** Whether a click in the card finds the icon. */
    hits: (x: number, y: number, inside = 'card') =>
      s.graph.hitTest({ x, y }, s.id(inside))?.name === 'icon',
    place: () => s.graph.getAbsolutePosition(s.id('icon'))
  }
}

describe('a layer in a frame is found where it shows', () => {
  test('from the place of the frame', () => {
    const { hits, place } = card()
    expect(place()).toEqual({ x: 120, y: 120 })
    expect(hits(130, 130)).toBe(true)
    expect(hits(30, 30)).toBe(false)
  })

  test('in a frame that is turned', () => {
    // Half a turn around the middle of the card brings the icon to its other corner.
    const { hits } = card({ rotation: 180 })
    expect(hits(260, 160)).toBe(true)
    expect(hits(130, 130)).toBe(false)
    // An eighth of a turn: its middle was 60 left of and 10 above that of the card.
    const eighth = card({ rotation: 45 })
    const [dx, dy] = [-60, -10]
    const x = 200 + (dx - dy) * Math.SQRT1_2
    const y = 150 + (dx + dy) * Math.SQRT1_2
    expect(eighth.hits(x, y)).toBe(true)
    expect(eighth.hits(140, 140)).toBe(false)
  })

  test('in a frame that is flipped', () => {
    const { hits } = card({ flipX: true })
    expect(hits(260, 140)).toBe(true)
    expect(hits(130, 140)).toBe(false)
  })

  test('as soon as the frame is flipped, or the layer goes to another', () => {
    const { graph, id, hits, place } = card()
    expect(hits(130, 130)).toBe(true)
    graph.updateNodePreview(id('card'), { flipX: true })
    expect([hits(270, 130), hits(130, 130)]).toEqual([true, false])
    graph.updateNode(id('card'), { flipX: false })
    expect(place()).toEqual({ x: 120, y: 120 })

    graph.reorderChild(id('icon'), id('other'), 0)
    expect(place()).toEqual({ x: 420, y: 120 })
    expect(hits(430, 130, 'other')).toBe(true)
  })
})

test('a layer cannot be put in one that it holds', () => {
  const { graph, id, layer, page } = card()
  graph.reorderChild(id('card'), id('icon'), 0)
  expect(layer('card').parentId).toBe(page)
  expect(layer('icon').parentId).toBe(id('card'))
})
