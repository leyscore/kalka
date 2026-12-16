import { describe, expect, test } from 'bun:test'

import { differingAreas, type Pixels } from '@/app/review/compare/diff'

function blank(width: number, height: number, gray = 255): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let index = 0; index < data.length; index += 4) {
    data[index] = gray
    data[index + 1] = gray
    data[index + 2] = gray
    data[index + 3] = 255
  }
  return { width, height, data }
}

function paint(pixels: Pixels, x: number, y: number, width: number, height: number, gray: number) {
  for (let row = y; row < y + height; row++) {
    for (let column = x; column < x + width; column++) {
      const index = (row * pixels.width + column) * 4
      pixels.data[index] = gray
      pixels.data[index + 1] = gray
      pixels.data[index + 2] = gray
    }
  }
}

describe('differing areas', () => {
  test('identical renders do not differ, and neither do small shifts of antialiasing', () => {
    const a = blank(120, 80)
    const b = blank(120, 80, 245)
    expect(differingAreas(a, b)).toEqual([])
  })

  test('each changed block is one area on the cell grid, largest first', () => {
    const a = blank(120, 120)
    const b = blank(120, 120)
    paint(b, 5, 5, 10, 10, 0)
    paint(b, 60, 60, 40, 30, 0)
    expect(differingAreas(a, b, { cell: 12 })).toEqual([
      { x: 60, y: 60, width: 48, height: 36 },
      { x: 0, y: 0, width: 24, height: 24 }
    ])
  })

  test('where only one render reaches, as a taller page, everything differs', () => {
    const a = blank(48, 48)
    const b = blank(48, 72)
    expect(differingAreas(a, b, { cell: 12 })).toEqual([{ x: 0, y: 48, width: 48, height: 24 }])
  })
})
