import { describe, expect, test } from 'bun:test'

import { at, box, frame, stage } from '#scene-graph-tests/helpers/stage'

import { drawnLayers, setDrawnShifts } from '@kalka/scene-graph'
import { getAbsolutePosition } from '@kalka/scene-graph/coordinate'

/** A dialog laid out from the middle of a page, which draws it centered there. */
function centered() {
  const s = stage(
    frame('page', at(0, 0, 400), frame('dialog', at(200, 200, 100), box('button', at(10, 10, 20)))),
    box('beside', at(500, 0, 50))
  )
  const shift = () =>
    setDrawnShifts(s.graph, s.id('page'), new Map([[s.id('dialog'), { x: -50, y: -50 }]]))
  const click = (x: number, y: number) => s.graph.hitTestDeep({ x, y })?.name
  return { ...s, shift, click }
}

describe('a layer its page draws away from its place', () => {
  test('is clicked where it shows, with what it holds', () => {
    const { shift, click } = centered()
    expect(click(165, 165)).toBeUndefined()
    expect(shift()).toBe(true)
    expect(click(165, 165)).toBe('button')
    expect(click(215, 215)).not.toBe('button')
  })

  test('keeps the place the document gives it', () => {
    const { graph, id, shift } = centered()
    shift()
    const button = graph.getNode(id('button'))
    if (!button) throw new Error('No button')
    expect(graph.getAbsolutePosition(button.id)).toEqual({ x: 210, y: 210 })
    expect(getAbsolutePosition(button, drawnLayers(graph))).toEqual({ x: 160, y: 160 })
    expect(graph.getNode(id('dialog'))).toMatchObject({ x: 200, y: 200 })
  })

  test('keeps what is dropped in it, or taken out of it, where it was on the page', () => {
    const { graph, id, shift } = centered()
    shift()
    graph.reparentNode(id('beside'), id('dialog'))
    expect(graph.getNode(id('beside'))).toMatchObject({ x: 350, y: -150 })
    graph.reparentNode(id('button'), id('page'))
    expect(graph.getNode(id('button'))).toMatchObject({ x: 160, y: 160 })
  })

  test('is found at its place again once the page stops moving it', () => {
    const { graph, id, shift, click } = centered()
    shift()
    expect(click(165, 165)).toBe('button')
    expect(shift()).toBe(false)
    expect(setDrawnShifts(graph, id('page'), new Map())).toBe(true)
    expect(click(165, 165)).toBeUndefined()
    expect(click(215, 215)).toBe('button')
    expect(drawnLayers(graph)).toBe(graph)
  })
})
