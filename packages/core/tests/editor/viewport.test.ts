import { describe, expect, test } from 'bun:test'

import { at, frame, stage, type Drawing } from '#core-tests/helpers/stage'

const VIEW = { width: 800, height: 600 }

/** An editor in an 800 by 600 window, with the point of the page at its middle. */
function windowOn(...drawings: Drawing[]) {
  const drawn = stage(drawings, { getViewportSize: () => VIEW })
  const { state } = drawn.editor
  const middle = () => ({
    x: (VIEW.width / 2 - state.panX) / state.zoom,
    y: (VIEW.height / 2 - state.panY) / state.zoom
  })
  return { ...drawn, state, middle }
}

describe('zooming', () => {
  test.each([0.5, 1, 4])('to %p keeps what is in the middle there', (level) => {
    const { editor, state, middle } = windowOn()
    Object.assign(state, { zoom: 2, panX: -300, panY: 120 })
    const before = middle()
    editor.zoomToLevel(level)
    expect([state.zoom, middle()]).toEqual([level, before])
  })

  test('on a point puts it in the middle, unless it is too far to be told apart', () => {
    const { editor, state, middle } = windowOn()
    for (const x of [300, 1e308]) {
      editor.centerOn(x, 200, 2)
      expect([state.zoom, middle()]).toEqual([2, { x: 300, y: 200 }])
    }
  })

  test('on a small selection stops at 100%, unless told it may go past', () => {
    const { editor, state, middle, select } = windowOn(frame('Small', at(100, 100, 180, 200)))
    select('Small')
    editor.zoomToSelection()
    expect([state.zoom, middle()]).toEqual([1, { x: 190, y: 200 }])
    editor.zoomToSelection(Number.POSITIVE_INFINITY)
    expect(state.zoom).toBeGreaterThan(1)
    expect(state.zoom * 200).toBeLessThanOrEqual(VIEW.height)
    expect(middle().x).toBeCloseTo(190)
    expect(middle().y).toBeCloseTo(200)
  })
})

describe('revealing layers', () => {
  const reveal = (box: ReturnType<typeof at>) => {
    const { editor, id, state, middle } = windowOn(frame('Card', box))
    const before = middle()
    editor.revealNodes([id('Card')])
    return { zoom: state.zoom, before, middle: middle() }
  }

  test('already in view moves nothing', () => {
    const { zoom, before, middle } = reveal(at(100, 100, 200, 100))
    expect([zoom, middle]).toEqual([1, before])
  })

  test('out of view puts them in the middle at the same zoom', () => {
    expect(reveal(at(2000, 1000, 200, 100))).toMatchObject({
      zoom: 1,
      middle: { x: 2100, y: 1050 }
    })
  })

  test('too large to fit zooms out until they do', () => {
    const { zoom, middle } = reveal(at(0, 0, 3000, 100))
    expect(zoom).toBeLessThan(1)
    expect(3000 * zoom).toBeLessThanOrEqual(VIEW.width)
    expect(middle.x).toBeCloseTo(1500)
  })
})

test('each gesture that moves the view is numbered, from its start to its end', () => {
  const { editor } = windowOn()
  const told: string[] = []
  editor.onEditorEvent('navigation:changed', ({ phase, generation }) => {
    told.push(`${phase} ${generation}`)
  })
  const phases = ['zoom', 'zoom', 'settling', 'zoom', 'idle'] as const
  phases.forEach((phase, i) => editor.setNavigationPhase(phase, 10 * i))
  expect(told).toEqual(['zoom 1', 'zoom 1', 'settling 1', 'zoom 2', 'idle 2'])
})
