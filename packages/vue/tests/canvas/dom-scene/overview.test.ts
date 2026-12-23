import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { composeOverview } from '#vue/canvas/dom-scene/overview'

interface Draw {
  x: number
  y: number
  width: number
  height: number
}

/** The canvas a test composes into: it records where each thumbnail is drawn. */
class RecordingCanvas {
  static last: RecordingCanvas | null = null
  readonly draws: Draw[] = []
  constructor(
    readonly width: number,
    readonly height: number
  ) {
    RecordingCanvas.last = this
  }
  getContext() {
    return {
      imageSmoothingQuality: 'low',
      drawImage: (_image: unknown, x: number, y: number, width: number, height: number) => {
        this.draws.push({ x, y, width, height })
      }
    }
  }
}

const thumbnail = Reflect.get({ canvas: {} }, 'canvas') as CanvasImageSource
const original = Reflect.get(globalThis, 'OffscreenCanvas')

beforeEach(() => {
  Reflect.set(globalThis, 'OffscreenCanvas', RecordingCanvas)
})
afterEach(() => {
  Reflect.set(globalThis, 'OffscreenCanvas', original)
})

describe('artboard overview', () => {
  test('every thumbnail is drawn where its artboard lies, within the pixels allowed', () => {
    const overview = composeOverview(
      [
        {
          box: { x: 100, y: 100, width: 400, height: 200 },
          content: 0,
          thumbnail: { content: 0, canvas: thumbnail }
        },
        {
          box: { x: 700, y: 100, width: 400, height: 400 },
          content: 2,
          thumbnail: { content: 2, canvas: thumbnail }
        }
      ],
      100_000
    )
    expect(overview?.bounds).toEqual({ x: 100, y: 100, width: 1000, height: 400 })
    const canvas = RecordingCanvas.last
    expect(canvas?.width).toBe(500)
    expect(canvas?.height).toBe(200)
    expect(canvas?.draws).toEqual([
      { x: 0, y: 0, width: 200, height: 100 },
      { x: 300, y: 0, width: 200, height: 200 }
    ])
  })

  test('there is none until each artboard has a thumbnail of what it draws now', () => {
    const box = { x: 0, y: 0, width: 100, height: 100 }
    expect(composeOverview([], 1e6)).toBeNull()
    expect(composeOverview([{ box, content: 0, thumbnail: null }], 1e6)).toBeNull()
    expect(
      composeOverview([{ box, content: 1, thumbnail: { content: 0, canvas: thumbnail } }], 1e6)
    ).toBeNull()
    expect(
      composeOverview(
        [{ box: null, content: 0, thumbnail: { content: 0, canvas: thumbnail } }],
        1e6
      )
    ).toBeNull()
  })
})
