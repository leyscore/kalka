import { describe, expect, test } from 'bun:test'

import { mainTint } from '@/app/home/folder-tint'

type Color = readonly [number, number, number]

const pixels = (...colors: Color[]) =>
  new Uint8ClampedArray(colors.flatMap((color) => [...color, 255]))
const RED: Color = [230, 40, 40]
const BLUE: Color = [40, 60, 230]
const WHITE: Color = [255, 255, 255]

function read(...colors: Color[]): { chroma: number; hue: number } {
  const tint = mainTint(pixels(...colors))
  if (!tint) throw new Error('No tint')
  const [chroma, hue] = tint.split(' ').map(Number)
  return { chroma, hue }
}

describe('the tint of a folder', () => {
  test('is none for a design in black, white and greys', () => {
    expect(mainTint(pixels(WHITE, [0, 0, 0], [128, 128, 128]))).toBeNull()
  })

  test('is the color the design shows most', () => {
    expect(read(RED, RED, BLUE).hue).toBeLessThan(50)
    expect(read(BLUE, BLUE, RED).hue).toBeGreaterThan(240)
  })

  test('is fainter for a page with little color, and never strong', () => {
    const page = read(RED, ...Array.from({ length: 9 }, () => WHITE))
    const poster = read(RED)
    expect(page.chroma).toBeLessThan(poster.chroma)
    expect(poster.chroma).toBeLessThan(0.1)
  })
})
