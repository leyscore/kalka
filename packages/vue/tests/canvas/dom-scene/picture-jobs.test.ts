import { describe, expect, test } from 'bun:test'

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

/** A bitmap of a thumbnail; only its size and close are read. */
const bitmap: ImageBitmap = { width: 256, height: 160, close: () => undefined }

describe('picture jobs', () => {
  test('a kept thumbnail is looked for before any picture is taken', () => {
    const slot = pictured()
    expect(
      pictureJob(slot, view, 0, { lookups: true, lookupsReady: true, keeps: true })?.kind
    ).toBe('lookup')
    expect(
      pictureJob(slot, view, 0, { lookups: false, lookupsReady: false, keeps: false })?.kind
    ).toBe('thumbnail')
  })

  test('a current thumbnail stands in when zoomed out, and is drawn to keep after', () => {
    const slot = pictured()
    slot.looked = true
    slot.thumbnail = { content: 0, kept: false, scale: 0.15, bitmap }
    expect(
      pictureJob(slot, view, 0, { lookups: true, lookupsReady: true, keeps: false })
    ).toBeNull()
    slot.key = 'k'
    const keep = pictureJob(slot, view, 0, { lookups: true, lookupsReady: true, keeps: true })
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
    slot.thumbnail = { content: 0, kept: true, scale: 0.15, bitmap }
    slot.edited()
    expect(slot.looked).toBe(false)
    expect(
      pictureJob(slot, view, 0, { lookups: true, lookupsReady: true, keeps: true })?.kind
    ).toBe('lookup')
  })
})
