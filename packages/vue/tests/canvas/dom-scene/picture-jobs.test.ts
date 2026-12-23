import { describe, expect, test } from 'bun:test'

import { DISPLAY_LIST_VERSION } from '@kalka/core/display-list'

import { jobRank, pictureJob } from '#vue/canvas/dom-scene/picture-jobs'
import { ArtboardSlot } from '#vue/canvas/dom-scene/slot'

const view = { panX: 0, panY: 0, zoom: 0.05, width: 1920, height: 1080, pixelRatio: 1 }

/** A sleeping artboard pictured on screen, never placed in a document. */
function pictured(): ArtboardSlot {
  const world = Reflect.get<object, string>({ world: {} }, 'world')
  const slot = new ArtboardSlot('a', world as HTMLElement, 'pictured')
  slot.box = { x: 0, y: 0, width: 1440, height: 900, ink: { top: 0, right: 0, bottom: 0, left: 0 } }
  slot.target = 'pictured'
  return slot
}

/** The canvas of a thumbnail, which choosing a picture does not read. */
const canvas = Reflect.get<object, string>({ canvas: {} }, 'canvas') as HTMLCanvasElement

describe('picture jobs', () => {
  test('a kept thumbnail is looked for before any picture is taken', () => {
    const slot = pictured()
    expect(
      pictureJob(slot, view, 0, { lookups: true, lookupsReady: true, keeps: true, lists: false })
        ?.kind
    ).toBe('lookup')
    expect(
      pictureJob(slot, view, 0, { lookups: false, lookupsReady: false, keeps: false, lists: false })
        ?.kind
    ).toBe('thumbnail')
  })

  test('a current thumbnail stands in when zoomed out, and is drawn to keep after', () => {
    const slot = pictured()
    slot.looked = true
    slot.thumbnail = { content: 0, kept: false, scale: 0.15, canvas }
    expect(
      pictureJob(slot, view, 0, { lookups: true, lookupsReady: true, keeps: false, lists: false })
    ).toBeNull()
    slot.key = 'k'
    const keep = pictureJob(slot, view, 0, {
      lookups: true,
      lookupsReady: true,
      keeps: true,
      lists: false
    })
    expect(keep?.kind).toBe('keep')
    // Kept thumbnails come after every picture the view wants, before those the page takes.
    expect(jobRank({ slot, kind: 'pictured', scale: 0, urgent: true }, 1e6)).toBeLessThan(
      jobRank({ slot, kind: 'keep', scale: 0, urgent: false }, 0)
    )
    expect(jobRank({ slot, kind: 'keep', scale: 0, urgent: false }, 0)).toBeLessThan(
      jobRank({ slot, kind: 'thumbnail', scale: 0, urgent: false }, 1e6)
    )
  })

  test('an edit makes the thumbnail stale, so a new one is due', () => {
    const slot = pictured()
    slot.looked = true
    slot.thumbnail = { content: 0, kept: true, scale: 0.15, canvas }
    slot.edited()
    expect(slot.looked).toBe(false)
    expect(
      pictureJob(slot, view, 0, { lookups: true, lookupsReady: true, keeps: true, lists: false })
        ?.kind
    ).toBe('lookup')
  })

  test('a display list is asked of the browser once, before any snapshot or kept thumbnail', () => {
    const slot = pictured()
    slot.looked = true
    slot.key = 'k'
    const options = { lookups: true, lookupsReady: true, keeps: true, lists: true }
    const job = pictureJob(slot, { ...view, zoom: 1 }, 0, options)
    expect(job?.kind).toBe('list')
    expect(job?.urgent).toBe(true)
    // Asked once: with or without an answer, the pictures that follow are the usual ones.
    slot.listed = true
    expect(pictureJob(slot, { ...view, zoom: 0.25 }, 0, options)?.kind).toBe('pictured')
    slot.edited()
    expect(slot.listed).toBe(false)
  })

  test('a display list for later comes after what the view wants, before kept thumbnails', () => {
    const slot = pictured()
    const later = jobRank({ slot, kind: 'list', scale: 0, urgent: false }, 0)
    expect(jobRank({ slot, kind: 'pictured', scale: 0, urgent: true }, 1e6)).toBeLessThan(later)
    expect(later).toBeLessThan(jobRank({ slot, kind: 'keep', scale: 0, urgent: false }, 0))
  })

  test('a snapshot too small to be sharp on screen is not taken', () => {
    const options = { lookups: true, lookupsReady: true, keeps: false, lists: true }
    const slot = pictured()
    slot.looked = true
    slot.listed = true
    slot.key = 'k'
    slot.thumbnail = { content: 0, kept: true, scale: 0.15, canvas }
    for (const zoom of [0.5, 0.9, 1, 1.09, 2]) {
      expect(pictureJob(slot, { ...view, zoom, pixelRatio: 2 }, 0, options)).toBeNull()
    }
    expect(pictureJob(slot, { ...view, zoom: 0.2, pixelRatio: 2 }, 0, options)).toMatchObject({
      kind: 'pictured',
      scale: 0.4
    })
  })

  test('a list picture drawn mid-zoom is drawn again where the zoom ends', () => {
    const slot = pictured()
    slot.looked = true
    slot.listed = true
    slot.key = 'k'
    slot.kept = true
    slot.thumbnail = { content: 0, kept: true, scale: 0.15, canvas }
    slot.snapshot = { version: slot.version, scale: 0.4, pixels: 1 }
    const options = { lookups: true, lookupsReady: true, keeps: true, lists: true }
    const at100 = { ...view, zoom: 1 }
    // A snapshot taken in the page is left as it is within a quarter of the scale it can hold.
    expect(pictureJob(slot, at100, 0, options)).toBeNull()
    // One a list draws is not: nothing waits for it, so it is drawn sharp.
    slot.list = {
      content: slot.content,
      list: {
        version: DISPLAY_LIST_VERSION,
        width: 1440,
        height: 900,
        ops: [],
        fonts: [],
        images: [],
        unsupported: []
      }
    }
    expect(pictureJob(slot, at100, 0, options)?.kind).toBe('pictured')
    slot.snapshot = { version: slot.version, scale: 1, pixels: 1 }
    expect(pictureJob(slot, at100, 0, options)).toBeNull()
  })

  test('a thumbnail taken over from another canvas is checked against what the artboard draws', () => {
    const slot = pictured()
    slot.thumbnail = { content: 0, kept: true, scale: 0.15, canvas }
    const options = { lookups: true, lookupsReady: true, keeps: true, lists: true }
    // Its own thumbnail, current: nothing to look up.
    slot.looked = true
    slot.key = 'k'
    slot.listed = true
    slot.kept = true
    expect(pictureJob(slot, view, 0, options)).toBeNull()
    // Taken over: shown at once, and its key is still looked up.
    slot.looked = false
    slot.key = null
    slot.adoptedKey = 'k'
    expect(pictureJob(slot, view, 0, options)?.kind).toBe('lookup')
  })
})
