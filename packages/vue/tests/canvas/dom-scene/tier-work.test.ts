import { afterAll, afterEach, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  ArtboardTierWork,
  HOLD_RETRY_MS,
  REST_MS,
  RERASTER_ZOOM,
  needsReraster,
  type TierProjector
} from '#vue/canvas/dom-scene/tier-work'

const idle: Array<() => void> = []
const original = Reflect.get(globalThis, 'window')
Reflect.set(globalThis, 'window', {
  requestIdleCallback: (task: () => void) => idle.push(task),
  cancelIdleCallback: () => undefined
})
afterEach(() => {
  idle.length = 0
})
afterAll(() => {
  if (original === undefined) Reflect.deleteProperty(globalThis, 'window')
  else Reflect.set(globalThis, 'window', original)
})

/** A projector with one sleeping artboard's snapshot left to take. */
function projector() {
  const work = { captures: 0 }
  const stub: TierProjector = {
    get world(): HTMLElement {
      throw new Error('The view is not followed here')
    },
    setView: () => undefined,
    applyTiers: () => false,
    nextUnmeasured: () => null,
    markMeasured: () => undefined,
    get needsCapture() {
      return work.captures === 0
    },
    captureNext: async () => {
      work.captures++
      return true
    }
  }
  return { work, projector: stub }
}

describe('artboard idle work', () => {
  test('indexes where the page has its layers before the pointer looks one up', () => {
    const { work, projector: p } = projector()
    const graph = new SceneGraph()
    graph.layerIndex.minLayers = 0
    const page = graph.getPages()[0].id
    for (let index = 0; index < 20; index++) graph.createNode('RECTANGLE', page)
    const tiers = new ArtboardTierWork(
      p,
      () => graph,
      () => undefined,
      { transforming: false, editingTextId: null, currentPageId: page }
    )
    work.captures = 1
    expect(graph.layerIndex.isReady(page)).toBe(false)
    tiers.apply()
    idle.shift()?.()
    expect(graph.layerIndex.isReady(page)).toBe(true)
    tiers.destroy()
  })

  test('looks for none while the view moves, and starts once it rests', async () => {
    const { work, projector: p } = projector()
    let looked = 0
    p.nextUnmeasured = () => {
      looked++
      return null
    }
    let redraws = 0
    const tiers = new ArtboardTierWork(
      p,
      () => new SceneGraph(),
      () => {
        redraws++
        tiers.apply()
      }
    )
    tiers.moved()
    tiers.apply()
    tiers.apply()
    expect(looked).toBe(0)
    expect(idle).toHaveLength(0)
    await Bun.sleep(REST_MS + 50)
    expect(redraws).toBe(1)
    idle.shift()?.()
    expect(work.captures).toBe(1)
    tiers.destroy()
  })

  test('waits while a gesture edits layers and runs once it ends', async () => {
    const { work, projector: p } = projector()
    let transforming = true
    let redraws = 0
    const tiers = new ArtboardTierWork(
      p,
      () => new SceneGraph(),
      () => {
        redraws++
        tiers.apply()
      },
      {
        get transforming() {
          return transforming
        },
        editingTextId: null,
        currentPageId: ''
      }
    )
    tiers.apply()
    idle.shift()?.()
    await Bun.sleep(REST_MS + 20)
    expect(work.captures).toBe(0)
    expect(redraws).toBe(1)

    transforming = false
    idle.shift()?.()
    await Bun.sleep(0)
    expect(work.captures).toBe(1)
    tiers.destroy()
  })

  test('a scroll right after a zoom draws the layer again at the zoom it stopped at', () => {
    const style = { willChange: '', transform: '' }
    const world = { style, ownerDocument: { defaultView: null } }
    const stub: TierProjector = {
      get world(): HTMLElement {
        return Reflect.get<object, string>({ world }, 'world')
      },
      setView: () => undefined,
      applyTiers: () => false,
      nextUnmeasured: () => null,
      markMeasured: () => undefined,
      needsCapture: false,
      captureNext: async () => false
    }
    const tiers = new ArtboardTierWork(
      stub,
      () => new SceneGraph(),
      () => undefined
    )
    const changes: string[] = []
    // Zoom from 84 % to 120 %, less than 1.5×, then scroll without resting.
    for (const [panY, zoom] of [
      [0, 0.84],
      [0, 1],
      [0, 1.2],
      [-100, 1.2],
      [-200, 1.2],
      [-300, 1.2]
    ] as const) {
      tiers.follow({ panX: 0, panY, zoom })
      changes.push(style.willChange)
    }
    // Let go once at the zoom it stopped at, then kept: the scroll moves a sharp layer.
    expect(changes).toEqual(['transform', 'transform', 'transform', '', 'transform', 'transform'])
    tiers.destroy()
  })
})

describe('artboard pictures during a text edit', () => {
  test('wait for the edit to end, then are taken without another redraw', async () => {
    const { work, projector: p } = projector()
    let typing = true
    const tiers = new ArtboardTierWork(
      p,
      () => new SceneGraph(),
      () => tiers.apply(),
      {
        transforming: false,
        get editingTextId() {
          return typing ? 'text' : null
        },
        currentPageId: ''
      }
    )
    tiers.apply()
    idle.shift()?.()
    await Bun.sleep(HOLD_RETRY_MS + 50)
    expect(work.captures).toBe(0)

    typing = false
    await Bun.sleep(HOLD_RETRY_MS + 50)
    expect(work.captures).toBe(1)
    tiers.destroy()
  })

  test('a scroll right after a zoom draws the layer again at the zoom it stopped at', () => {
    const style = { willChange: '', transform: '' }
    const world = { style, ownerDocument: { defaultView: null } }
    const stub: TierProjector = {
      get world(): HTMLElement {
        return Reflect.get<object, string>({ world }, 'world')
      },
      setView: () => undefined,
      applyTiers: () => false,
      nextUnmeasured: () => null,
      markMeasured: () => undefined,
      needsCapture: false,
      captureNext: async () => false
    }
    const tiers = new ArtboardTierWork(
      stub,
      () => new SceneGraph(),
      () => undefined
    )
    const changes: string[] = []
    // Zoom from 84 % to 120 %, less than 1.5×, then scroll without resting.
    for (const [panY, zoom] of [
      [0, 0.84],
      [0, 1],
      [0, 1.2],
      [-100, 1.2],
      [-200, 1.2],
      [-300, 1.2]
    ] as const) {
      tiers.follow({ panX: 0, panY, zoom })
      changes.push(style.willChange)
    }
    // Let go once at the zoom it stopped at, then kept: the scroll moves a sharp layer.
    expect(changes).toEqual(['transform', 'transform', 'transform', '', 'transform', 'transform'])
    tiers.destroy()
  })
})

describe('artboard idle work in slices', () => {
  test('starts every picture it may in one slice, and the rest as earlier ones finish', async () => {
    const pending: Array<() => void> = []
    let left = 10
    const stub: TierProjector = {
      get world(): HTMLElement {
        throw new Error('The view is not followed here')
      },
      setView: () => undefined,
      applyTiers: () => false,
      nextUnmeasured: () => null,
      markMeasured: () => undefined,
      // Four pictures at most are taken at once.
      get needsCapture() {
        return left > 0 && pending.length < 4
      },
      captureNext: () => {
        left--
        return new Promise<boolean>((resolve) => {
          pending.push(() => resolve(true))
        })
      }
    }
    const tiers = new ArtboardTierWork(
      stub,
      () => new SceneGraph(),
      () => undefined
    )
    tiers.apply()
    idle.shift()?.()
    // One idle period started four, not one.
    expect(pending.length).toBe(4)
    expect(left).toBe(6)
    // A finished picture starts the next slice on the next task, without waiting for the page
    // to be idle: a page drawing a frame after each picture never is.
    pending.splice(0, 2).forEach((finish) => finish())
    await Bun.sleep(10)
    expect(idle.length).toBe(0)
    expect(left).toBe(4)
    tiers.destroy()
  })

  test('a scroll right after a zoom draws the layer again at the zoom it stopped at', () => {
    const style = { willChange: '', transform: '' }
    const world = { style, ownerDocument: { defaultView: null } }
    const stub: TierProjector = {
      get world(): HTMLElement {
        return Reflect.get<object, string>({ world }, 'world')
      },
      setView: () => undefined,
      applyTiers: () => false,
      nextUnmeasured: () => null,
      markMeasured: () => undefined,
      needsCapture: false,
      captureNext: async () => false
    }
    const tiers = new ArtboardTierWork(
      stub,
      () => new SceneGraph(),
      () => undefined
    )
    const changes: string[] = []
    // Zoom from 84 % to 120 %, less than 1.5×, then scroll without resting.
    for (const [panY, zoom] of [
      [0, 0.84],
      [0, 1],
      [0, 1.2],
      [-100, 1.2],
      [-200, 1.2],
      [-300, 1.2]
    ] as const) {
      tiers.follow({ panX: 0, panY, zoom })
      changes.push(style.willChange)
    }
    // Let go once at the zoom it stopped at, then kept: the scroll moves a sharp layer.
    expect(changes).toEqual(['transform', 'transform', 'transform', '', 'transform', 'transform'])
    tiers.destroy()
  })
})

describe('the moving world layer', () => {
  test('is drawn again once the zoom moves past the scale it was drawn at', () => {
    expect(needsReraster(1, 1)).toBe(false)
    expect(needsReraster(RERASTER_ZOOM * 0.9, 1)).toBe(false)
    expect(needsReraster(RERASTER_ZOOM * 1.1, 1)).toBe(true)
    // Zooming out far enough draws it again too, rather than keep a huge bitmap.
    expect(needsReraster(1 / (RERASTER_ZOOM * 1.1), 1)).toBe(true)
    expect(needsReraster(1, 0)).toBe(false)
  })

  test('a zoom from the whole page to 100 % lets the layer go and takes it again', () => {
    const style = { willChange: '', transform: '' }
    const world = { style, ownerDocument: { defaultView: null } }
    const stub: TierProjector = {
      // Only its style and window are read as the view is followed.
      get world(): HTMLElement {
        return Reflect.get<object, string>({ world }, 'world')
      },
      setView: () => undefined,
      applyTiers: () => false,
      nextUnmeasured: () => null,
      markMeasured: () => undefined,
      needsCapture: false,
      captureNext: async () => false
    }
    const tiers = new ArtboardTierWork(
      stub,
      () => new SceneGraph(),
      () => undefined
    )
    const changes: string[] = []
    for (const zoom of [0.07, 0.07, 0.08, 0.1, 0.12, 0.2, 0.35, 0.6, 1]) {
      tiers.follow({ panX: 0, panY: 0, zoom })
      changes.push(style.willChange)
    }
    // Promoted at 0.07; dropped for one frame each time the zoom drifts past 1.5×, then taken again.
    expect(changes).toEqual([
      'transform',
      'transform',
      'transform',
      'transform',
      '',
      'transform',
      '',
      'transform',
      ''
    ])
    tiers.destroy()
  })

  test('a scroll right after a zoom draws the layer again at the zoom it stopped at', () => {
    const style = { willChange: '', transform: '' }
    const world = { style, ownerDocument: { defaultView: null } }
    const stub: TierProjector = {
      get world(): HTMLElement {
        return Reflect.get<object, string>({ world }, 'world')
      },
      setView: () => undefined,
      applyTiers: () => false,
      nextUnmeasured: () => null,
      markMeasured: () => undefined,
      needsCapture: false,
      captureNext: async () => false
    }
    const tiers = new ArtboardTierWork(
      stub,
      () => new SceneGraph(),
      () => undefined
    )
    const changes: string[] = []
    // Zoom from 84 % to 120 %, less than 1.5×, then scroll without resting.
    for (const [panY, zoom] of [
      [0, 0.84],
      [0, 1],
      [0, 1.2],
      [-100, 1.2],
      [-200, 1.2],
      [-300, 1.2]
    ] as const) {
      tiers.follow({ panX: 0, panY, zoom })
      changes.push(style.willChange)
    }
    // Let go once at the zoom it stopped at, then kept: the scroll moves a sharp layer.
    expect(changes).toEqual(['transform', 'transform', 'transform', '', 'transform', 'transform'])
    tiers.destroy()
  })
})
