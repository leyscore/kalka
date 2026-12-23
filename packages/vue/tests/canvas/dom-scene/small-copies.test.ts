import { describe, expect, test } from 'bun:test'

import { COPIES_A_FRAME, SmallCopies, copyScale } from '#vue/canvas/dom-scene/small-copies'

/** A picture whose document counts the canvases made to copy it. */
function picture(width = 640, height = 320) {
  const made: { width: number; height: number }[] = []
  const ownerDocument = {
    createElement: () => {
      const copy = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: () => made.push(copy) })
      }
      return copy
    }
  }
  const canvas = { width, height, ownerDocument }
  return { made, source: Reflect.get<object, string>({ canvas }, 'canvas') as HTMLCanvasElement }
}

function copies() {
  const small = new SmallCopies()
  small.startFrame()
  return small
}

describe('small copies of pictures', () => {
  test('are halved until twice as wide as they are drawn', () => {
    expect(copyScale(640, 640)).toBe(1)
    expect(copyScale(640, 170)).toBe(1)
    expect(copyScale(640, 160)).toBe(1 / 2)
    expect(copyScale(640, 10)).toBe(1 / 32)
    expect(copyScale(640, 0)).toBe(1)
  })

  test('are made once and kept while the view moves and zooms a little', () => {
    const { made, source } = picture()
    const small = copies()
    const copy = small.of(source, 10)
    expect([copy.width, copy.height]).toEqual([20, 10])
    expect(small.of(source, 18)).toBe(copy)
    expect(small.of(source, 4)).toBe(copy)
    expect(made).toHaveLength(1)
  })

  test('are never stretched: a closer view takes a larger one, then the picture itself', () => {
    const { source } = picture()
    const small = copies()
    small.of(source, 10)
    expect(small.of(source, 40).width).toBe(80)
    expect(small.of(source, 400)).toBe(source)
  })

  test('are spread over frames when many are wanted at once', () => {
    const small = copies()
    for (let index = 0; index < COPIES_A_FRAME; index++) small.of(picture().source, 10)
    const { source } = picture()
    expect(small.of(source, 10)).toBe(source)
    small.startFrame()
    expect(small.of(source, 10)).not.toBe(source)
  })
})
