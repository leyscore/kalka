import { describe, expect, test } from 'bun:test'

import { GLIDE_MARGIN } from '#vue/canvas/dom-scene/glide'
import { ArtboardSlot } from '#vue/canvas/dom-scene/slot'
import type { ProjectorView } from '#vue/canvas/dom-scene/slots'
import { RestingSurface, sheetsOf } from '#vue/canvas/dom-scene/surface'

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

/** Where each canvas lies and what it draws, and what the page is left to draw. */
function shared(ordered: ReturnType<typeof artboards>, coveredFrom?: number) {
  const found = sheetsOf(ordered, coveredFrom)
  const places = (slots: Iterable<(typeof ordered)[number]>) =>
    Array.from(slots, (slot) => ordered.indexOf(slot))
  return (
    found && {
      sheets: found.sheets.map(({ order, slots }) => [order, places(slots)]),
      left: places(found.left)
    }
  )
}

describe('the artboards that rest', () => {
  test('go on a canvas above a live one from the first that covers it', () => {
    const page = artboards({ x: 0 }, { x: 50, live: true }, { x: 900 }, { x: 120 }, { x: 0 })
    expect(shared(page)).toEqual({
      sheets: [
        [null, [0, 2]],
        [5, [3, 4]]
      ],
      left: []
    })
  })

  test('are left to the page where they would take one canvas too many', () => {
    const pair = [{ x: 0, live: true }, { x: 0 }]
    const page = artboards(...pair, ...pair, ...pair, ...pair, { x: 50 }, { x: 900 })
    const { sheets, left } = shared(page) ?? {}
    expect(sheets).toEqual([
      [null, []],
      [3, [1]],
      [7, [3]],
      [11, [5, 9]]
    ])
    expect(left).toEqual([7, 8])
  })

  test('are left to the page above a preview, wherever they lie', () => {
    expect(shared(artboards({ x: 0 }, { x: 900 }), 3)).toEqual({ sheets: [[null, [0]]], left: [1] })
  })

  test('are all left to it when one blends with what lies below it', () => {
    expect(shared(artboards({ x: 0 }, { x: 900, blended: true }))).toBeNull()
  })
})

/** A surface whose contexts record what they are asked to draw and can be lost. */
function surface() {
  const drawn: unknown[][] = []
  const state = { lost: false, redraws: 0 }
  const listeners = new Map<string, () => void>()
  const canvas = () => ({
    dataset: {},
    style: { transform: '' },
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
  })
  const under: HTMLElement[] = []
  const inWorld: HTMLElement[] = []
  const world = {
    ownerDocument: { createElement: canvas },
    before: (element: HTMLElement) => under.push(element),
    append: (element: HTMLElement) => inWorld.push(element)
  }
  const resting = new RestingSurface(
    Reflect.get<object, string>({ world }, 'world') as HTMLElement,
    () => {
      state.redraws++
    }
  )
  return {
    resting,
    drawn,
    under,
    inWorld,
    state,
    emit: (event: string) => listeners.get(event)?.()
  }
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
    const edge = GLIDE_MARGIN * VIEW.pixelRatio
    resting.draw([near.slot, away.slot], VIEW)
    expect(drawn).toEqual([[near.source, edge + 11, edge, 100, 100]])

    // Off whole pixels while the view moves, where artboards would tremble on them.
    resting.invalidate()
    resting.draw([near.slot, away.slot], { ...VIEW, resting: false })
    expect(drawn).toHaveLength(1)
    expect(drawn[0][1]).toBeCloseTo(edge + 10.8)
    expect(drawn[0][3]).toBeCloseTo(100.3)
  })

  test('lies over a live artboard with those above it, still on the screen', () => {
    const { resting, drawn, inWorld } = surface()
    const live = pictured(resting, 0)
    live.slot.picture = null
    live.slot.order = 2
    const over = pictured(resting, 10)
    over.slot.order = 4
    resting.draw([live.slot, over.slot], VIEW)
    expect(over.onSurface).toEqual([true])
    expect(drawn).toHaveLength(1)
    const { zIndex, transform } = inWorld[0].style
    expect([zIndex, transform]).toEqual([
      '3',
      `scale(2) translate(${-0.4 - GLIDE_MARGIN}px, ${-GLIDE_MARGIN}px)`
    ])
  })

  test('only moves with the view until it rests or shows what was not drawn', () => {
    const { resting, drawn, under } = surface()
    const { style } = under[0]
    const slots = [pictured(resting, 0).slot, pictured(resting, 5000).slot]
    resting.draw(slots, VIEW)
    drawn.length = 0
    resting.draw(slots, { ...VIEW, panX: -99.6, resting: false })
    expect(drawn).toHaveLength(0)
    expect(style.transform).toBe(`translate(${-100 - GLIDE_MARGIN}px, ${-GLIDE_MARGIN}px) scale(1)`)

    resting.draw(slots, { ...VIEW, panX: -99.6 })
    expect(drawn).toHaveLength(1)
    expect(style.transform).toBe(`translate(${-GLIDE_MARGIN}px, ${-GLIDE_MARGIN}px) scale(1)`)
    resting.draw(slots, { ...VIEW, panX: -2000, resting: false })
    expect(drawn).toHaveLength(1)
    expect(style.transform).toBe(`translate(${-GLIDE_MARGIN}px, ${-GLIDE_MARGIN}px) scale(1)`)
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

  test('stays as it is while a live artboard moves, until that covers or frees another', () => {
    const { resting, drawn, inWorld, state } = surface()
    const live = pictured(resting, 500)
    live.slot.picture = null
    const { slot, onSurface } = pictured(resting, 0)
    slot.setOrder(2)
    resting.draw([live.slot, slot], VIEW)
    drawn.length = 0
    state.redraws = 0

    live.slot.moveTo({ x: 400, y: 0 })
    expect(state.redraws).toBe(1)
    resting.draw([live.slot, slot], VIEW)
    expect(drawn).toHaveLength(0)
    expect(onSurface).toEqual([true])
    expect(inWorld).toHaveLength(0)

    // It goes on a canvas above the live one, then back under.
    live.slot.moveTo({ x: 50, y: 0 })
    resting.draw([live.slot, slot], VIEW)
    expect(inWorld[0].style.zIndex).toBe(String(live.slot.order + 1))
    expect(drawn).toHaveLength(1)
    live.slot.moveTo({ x: 400, y: 0 })
    resting.draw([live.slot, slot], VIEW)
    expect(Reflect.get(inWorld[0], 'width')).toBe(0)
    expect(drawn).toHaveLength(1)
    expect(onSurface).toEqual([true, true, true])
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
