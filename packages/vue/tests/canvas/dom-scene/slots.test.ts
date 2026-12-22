import { expect, test } from 'bun:test'

import { DISPLAY_LIST_VERSION, type DisplayList } from '@kalka/core/display-list'
import { SceneGraph } from '@kalka/scene-graph'

import { ArtboardSlot } from '#vue/canvas/dom-scene/slot'
import { ArtboardSlots, type ArtboardSlotsHost } from '#vue/canvas/dom-scene/slots'

const LIST: DisplayList = {
  version: DISPLAY_LIST_VERSION,
  width: 1200,
  height: 800,
  ops: [],
  fonts: [],
  images: [],
  unsupported: []
}

test('an artboard whose display list cannot be drawn is not pictured in its place', async () => {
  const graph = new SceneGraph()
  let frames = 0
  const drawnAt: number[] = []
  const world = Reflect.get<object, string>({ world: {} }, 'world')
  const host: ArtboardSlotsHost = {
    graph: () => graph,
    destroyed: () => false,
    wake: () => undefined,
    sleep: () => undefined,
    holdsLock: () => false,
    activeArtboards: () => new Set(),
    reflow: () => undefined,
    changed: () => {
      frames++
    },
    snapshotSource: () => {
      throw new Error('No snapshot is taken in the page')
    },
    thumbnails: {
      get: async () => null,
      lists: {
        get: async () => null,
        capture: async () => null,
        draw: async (_key, _list, scale) => {
          drawnAt.push(scale)
          return null
        }
      }
    },
    thumbnailContext: () => '',
    ownerDocument: Reflect.get<object, string>({ document: {} }, 'document') as Document
  }
  const slots = new ArtboardSlots(host)
  const slot = new ArtboardSlot('a', world as HTMLElement, 'visible')
  slot.box = { x: 0, y: 0, width: 1200, height: 800, ink: { top: 0, right: 0, bottom: 0, left: 0 } }
  slot.key = 'k'
  slot.looked = true
  slot.listed = true
  slot.list = { content: slot.content, list: LIST }
  const bitmap: ImageBitmap = { width: 384, height: 256, close: () => undefined }
  slot.thumbnail = { content: slot.content, kept: true, scale: 0.32, bitmap }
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
