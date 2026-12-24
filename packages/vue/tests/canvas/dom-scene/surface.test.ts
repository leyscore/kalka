import { describe, expect, test } from 'bun:test'

import { ArtboardSlot } from '#vue/canvas/dom-scene/slot'
import type { ProjectorView } from '#vue/canvas/dom-scene/slots'
import { artboardsLeftToPage, RestingSurface } from '#vue/canvas/dom-scene/surface'

const INK = { top: 0, right: 0, bottom: 0, left: 0 }
const VIEW: ProjectorView = {
  panX: 0.4,
  panY: 0,
  zoom: 0.5,
  width: 1000,
  height: 800,
  pixelRatio: 2,
  resting: true
}

/** Artboards of 100 by 100 at `x`, back to front, on their place in the stacking order. */
function artboards(...at: { x: number; live?: boolean; blended?: boolean }[]) {
  return at.map(({ x, live = false, blended = false }, index) => ({
    box: { x, y: 0, width: 100, height: 100, ink: INK },
    picture: live ? null : { source: null, fill: 'red', radii: [0] },
    blended,
    order: 2 * index + 2
  }))
}

describe('the artboards left to the page', () => {
  test('are those above a live one they cover, and those above them in turn', () => {
    const [under, live, over, apart, overOver] = artboards(
      { x: 0 },
      { x: 50, live: true },
      { x: 120 },
      { x: 900 },
      { x: 200 }
    )
    const left = artboardsLeftToPage([under, live, over, apart, overOver])
    expect(left).toEqual(new Set([over, overOver]))
  })

  test('are those above a preview, wherever they lie', () => {
    const [below, above] = artboards({ x: 0 }, { x: 900 })
    expect(artboardsLeftToPage([below, above], 3)).toEqual(new Set([above]))
  })

  test('are all of them when one blends with what lies below it', () => {
    expect(artboardsLeftToPage(artboards({ x: 0 }, { x: 900, blended: true }))).toBeNull()
  })
})

/** A surface whose context records what it is asked to draw and can be lost. */
function surface() {
  const drawn: unknown[][] = []
  const state = { lost: false, redraws: 0 }
  const listeners = new Map<string, () => void>()
  const canvas = {
    dataset: {},
    style: {},
    width: 0,
    height: 0,
    addEventListener: (event: string, listener: () => void) => listeners.set(event, listener),
    getContext: () => ({
      isContextLost: () => state.lost,
      clearRect: () => {
        drawn.length = 0
      },
      drawImage: (...call: unknown[]) => drawn.push(call)
    })
  }
  const world = { ownerDocument: { createElement: () => canvas }, before: () => undefined }
  const resting = new RestingSurface(
    Reflect.get<object, string>({ world }, 'world') as HTMLElement,
    () => {
      state.redraws++
    }
  )
  return { resting, drawn, state, emit: (event: string) => listeners.get(event)?.() }
}

/** An artboard a picture stands in for, which counts who draws it. */
function pictured(resting: RestingSurface, x: number) {
  const slot = new ArtboardSlot(
    `at-${x}`,
    Reflect.get<object, string>({ world: {} }, 'world') as HTMLElement,
    'pictured',
    resting
  )
  const onSurface: boolean[] = []
  slot.drawOnSurface = (on) => onSurface.push(on)
  slot.box = { x, y: 0, width: 100.3, height: 100, ink: INK }
  const source = Reflect.get<object, string>(
    { canvas: { width: 200, height: 200 } },
    'canvas'
  ) as HTMLCanvasElement
  slot.picture = { source }
  return { slot, source, onSurface }
}

describe('the surface', () => {
  test('draws the artboards on screen, on whole pixels once the view rests', () => {
    const { resting, drawn } = surface()
    const near = pictured(resting, 10)
    const away = pictured(resting, 5000)
    resting.draw([near.slot, away.slot], VIEW)
    expect(drawn).toEqual([[near.source, 11, 0, 100, 100]])

    resting.draw([near.slot, away.slot], { ...VIEW, resting: false })
    expect(drawn).toHaveLength(1)
    expect(drawn[0][1]).toBeCloseTo(10.8)
    expect(drawn[0][3]).toBeCloseTo(100.3)
  })

  test('draws again only when the view or an artboard changed', () => {
    const { resting, drawn, state } = surface()
    const { slot } = pictured(resting, 0)
    resting.draw([slot], VIEW)
    drawn.length = 0
    resting.draw([slot], VIEW)
    expect(drawn).toHaveLength(0)

    slot.moveTo({ x: 40, y: 0 })
    expect(state.redraws).toBe(1)
    resting.draw([slot], VIEW)
    expect(drawn).toHaveLength(1)
  })

  test('gives the artboards back to the page while the graphics card has let it go', () => {
    const { resting, drawn, state, emit } = surface()
    const { slot, onSurface } = pictured(resting, 0)
    resting.draw([slot], VIEW)
    state.lost = true
    emit('contextlost')
    resting.draw([slot], VIEW)
    expect(drawn).toHaveLength(0)
    state.lost = false
    emit('contextrestored')
    resting.draw([slot], VIEW)
    expect(drawn).toHaveLength(1)
    expect(onSurface).toEqual([true, false, true])
    expect(state.redraws).toBe(2)
  })
})
