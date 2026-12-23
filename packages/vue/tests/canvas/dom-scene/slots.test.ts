import { expect, test } from 'bun:test'

import { DISPLAY_LIST_VERSION, type DisplayList } from '@kalka/core/display-list'
import { SceneGraph } from '@kalka/scene-graph'

import { ArtboardSlot } from '#vue/canvas/dom-scene/slot'
import { ArtboardSlots, type ArtboardSlotsHost } from '#vue/canvas/dom-scene/slots'
import type { DisplayListSource } from '#vue/canvas/dom-scene/thumbnails'

const LIST: DisplayList = {
  version: DISPLAY_LIST_VERSION,
  width: 1200,
  height: 800,
  ops: [],
  fonts: [],
  images: [],
  unsupported: []
}

/** A page's elements, of which these tests only read what a slot writes on them. */
const WORLD = Reflect.get<object, string>({ world: {} }, 'world') as HTMLElement

function hostWith(
  own: Partial<Pick<ArtboardSlotsHost, 'changed' | 'graph' | 'sleep' | 'wake'>> & {
    draw?: DisplayListSource['draw']
  }
): ArtboardSlotsHost {
  const graph = new SceneGraph()
  return {
    graph: own.graph ?? (() => graph),
    destroyed: () => false,
    wake: own.wake ?? (() => undefined),
    sleep: own.sleep ?? (() => undefined),
    holdsLock: () => false,
    activeArtboards: () => new Set(),
    reflow: () => undefined,
    changed: own.changed ?? (() => undefined),
    snapshotSource: () => {
      throw new Error('No snapshot is taken in the page')
    },
    thumbnails: {
      get: async () => null,
      lists: {
        get: async () => null,
        capture: async () => null,
        draw: own.draw ?? (async () => null)
      }
    },
    thumbnailContext: () => '',
    ownerDocument: Reflect.get<object, string>({ document: {} }, 'document') as Document
  }
}

test('an artboard whose display list cannot be drawn is not pictured in its place', async () => {
  let frames = 0
  const drawnAt: number[] = []
  const slots = new ArtboardSlots(
    hostWith({
      changed: () => {
        frames++
      },
      draw: async (_key, _list, scale) => {
        drawnAt.push(scale)
        return null
      }
    })
  )
  const slot = new ArtboardSlot('a', WORLD, 'visible')
  slot.box = { x: 0, y: 0, width: 1200, height: 800, ink: { top: 0, right: 0, bottom: 0, left: 0 } }
  slot.key = 'k'
  slot.looked = true
  slot.listed = true
  slot.list = { content: slot.content, list: LIST }
  const canvas = Reflect.get<object, string>({ canvas: {} }, 'canvas') as HTMLCanvasElement
  slot.thumbnail = { content: slot.content, kept: true, scale: 0.32, canvas }
  slots.set(slot)
  // 100 % on a Retina screen, where only its list stands in for it.
  slots.setView({
    panX: 0,
    panY: 0,
    zoom: 1,
    width: 1280,
    height: 800,
    pixelRatio: 2,
    resting: true
  })
  slot.target = slots.targetTier(slot)
  expect(slot.target).toBe('pictured')

  expect(await slots.captureNext()).toBe(false)
  expect(drawnAt).toEqual([2])
  expect(slot.drawable).toBeNull()
  // A frame is asked for, which keeps it live; until it comes, no small picture takes its place.
  expect(frames).toBe(1)
  expect(slots.needsCapture).toBe(false)
  expect(slots.targetTier(slot)).toBe('visible')
})

test('zooming out to the whole page puts every artboard with a thumbnail to sleep', () => {
  const frame = Reflect.get<object, string>(
    { frame: { style: {}, dataset: {} } },
    'frame'
  ) as HTMLIFrameElement
  const slots = new ArtboardSlots(
    hostWith({
      sleep: (slot) => {
        slot.frame = null
      }
    })
  )
  const all = Array.from({ length: 6 }, (_, index) => {
    const slot = new ArtboardSlot(`artboard-${index}`, WORLD, 'visible')
    slot.box = {
      x: index * 1300,
      y: 0,
      width: 1200,
      height: 800,
      ink: { top: 0, right: 0, bottom: 0, left: 0 }
    }
    slot.frame = frame
    slot.stale = false
    const canvas = Reflect.get<object, string>({ canvas: {} }, 'canvas') as HTMLCanvasElement
    slot.thumbnail = { content: slot.content, kept: true, scale: 0.32, canvas }
    slots.set(slot)
    return slot
  })
  slots.setView({
    panX: 0,
    panY: 0,
    zoom: 0.1,
    width: 1280,
    height: 800,
    pixelRatio: 1,
    resting: true
  })

  // One pass puts only a few to sleep, and asks for another as long as some are left.
  expect(slots.apply()).toBe(true)
  const left = all.filter((slot) => slot.live).length
  expect(left).toBeGreaterThan(0)
  expect(left).toBeLessThan(all.length)
  slots.apply()
  expect(all.filter((slot) => slot.live)).toHaveLength(0)
})

test('an artboard that moves keeps its size and all it draws past its edges', () => {
  const slot = new ArtboardSlot('a', WORLD, 'visible')
  slot.moveTo({ x: 5, y: 5 })
  expect(slot.box).toBeNull()

  const ink = { top: 4, right: 0, bottom: 12, left: 8 }
  slot.place({ x: -8, y: -4, width: 128, height: 96, ink }, '')
  slot.moveTo({ x: 300, y: 40 })
  expect(slot.box).toEqual({ x: 292, y: 36, width: 128, height: 96, ink })
})

test('an artboard near the screen keeps the picture its display list drew', () => {
  const slots = new ArtboardSlots(hostWith({}))
  const slot = new ArtboardSlot('a', WORLD, 'far')
  slot.box = {
    x: 3800,
    y: 0,
    width: 1200,
    height: 800,
    ink: { top: 0, right: 0, bottom: 0, left: 0 }
  }
  slot.list = { content: slot.content, list: LIST }
  const canvas = Reflect.get<object, string>({ canvas: {} }, 'canvas') as HTMLCanvasElement
  slot.thumbnail = { content: slot.content, kept: true, scale: 0.32, canvas }
  // More than a snapshot taken in the page holds, which its thumbnail would do as well as.
  slot.snapshot = { version: slot.version, scale: 1, pixels: 960_000 }
  slots.set(slot)
  slots.setView({
    panX: 0,
    panY: 0,
    zoom: 0.5,
    width: 500,
    height: 400,
    pixelRatio: 2,
    resting: true
  })
  slots.apply()
  expect(slot.tier).toBe('far')
  expect(slot.snapshot).not.toBeNull()
})

test('a zoom in wakes a light artboard at once and a heavy one when it rests', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const woken: string[] = []
  const slots = new ArtboardSlots(
    hostWith({
      graph: () => graph,
      wake: (slot) => {
        woken.push(slot.id)
      }
    })
  )
  const pictured = (layers: number, x: number) => {
    const artboard = graph.createNode('FRAME', page, { x, width: 400, height: 400 })
    const row = graph.createNode('FRAME', artboard.id)
    for (let index = 0; index < layers; index++) graph.createNode('RECTANGLE', row.id)
    const slot = new ArtboardSlot(artboard.id, WORLD, 'pictured')
    const ink = { top: 0, right: 0, bottom: 0, left: 0 }
    slot.box = { x, y: 0, width: 400, height: 400, ink }
    slots.set(slot)
    return artboard.id
  }
  const light = pictured(20, 0)
  const heavy = pictured(400, 500)
  const view = { panX: 0, panY: 0, zoom: 0.5, width: 1280, height: 800, pixelRatio: 1 }

  slots.setView({ ...view, resting: false })
  slots.apply()
  expect(woken).toEqual([light])

  slots.setView({ ...view, resting: true })
  slots.apply()
  expect(woken).toContain(heavy)
})
