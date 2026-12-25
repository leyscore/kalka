import { expect, test } from 'bun:test'

import { areaAround, paintedZone } from '@/app/editor/retouch/area'
import { canEnlarge, enlargementPrice } from '@/app/editor/retouch/enlarge'

const PHOTO = { width: 3000, height: 2000 }

test('the zone is what the brush covers, within the image', () => {
  const dot = { size: 100, points: [{ x: 20, y: 500 }] }
  expect(paintedZone([dot], PHOTO)).toEqual({ x: 0, y: 450, width: 70, height: 100 })
  const line = {
    size: 40,
    points: [
      { x: 1000, y: 1000 },
      { x: 2990, y: 1100 }
    ]
  }
  expect(paintedZone([dot, line], PHOTO)).toEqual({ x: 0, y: 450, width: 3000, height: 670 })
  expect(paintedZone([], PHOTO)).toBeNull()
  expect(paintedZone([{ size: 10, points: [{ x: -50, y: 10 }] }], PHOTO)).toBeNull()
})

test('a small zone is shown with what surrounds it, in a shape that fits it', () => {
  const zone = { x: 1400, y: 900, width: 200, height: 200 }
  expect(areaAround(zone, PHOTO)).toEqual({
    shape: '1:1',
    x: 1244,
    y: 744,
    width: 512,
    height: 512
  })
  const corner = areaAround({ x: 2900, y: 0, width: 100, height: 100 }, PHOTO)
  expect([corner.x + corner.width, corner.y]).toEqual([3000, 0])
  expect(areaAround({ x: 0, y: 900, width: 1600, height: 600 }, PHOTO).shape).toBe('16:9')
})

test('the zone is always whole in the area, which leaves the image only when no shape fits', () => {
  for (const zone of [
    { x: 0, y: 0, width: 3000, height: 1500 },
    { x: 100, y: 0, width: 300, height: 2000 },
    { x: 0, y: 0, ...PHOTO }
  ]) {
    const { x, y, width, height } = areaAround(zone, PHOTO)
    expect(x).toBeLessThanOrEqual(zone.x)
    expect(y).toBeLessThanOrEqual(zone.y)
    expect(x + width).toBeGreaterThanOrEqual(zone.x + zone.width - 0.01)
    expect(y + height).toBeGreaterThanOrEqual(zone.y + zone.height - 0.01)
  }
  const inside = areaAround({ x: 100, y: 0, width: 300, height: 2000 }, PHOTO)
  expect([inside.x >= 0, inside.x + inside.width <= PHOTO.width]).toEqual([true, true])
  const small = areaAround({ x: 10, y: 10, width: 20, height: 20 }, { width: 100, height: 60 })
  expect([small.width <= 100, small.height <= 60]).toEqual([true, true])
})

test('an image is enlarged only as far as it can still be shown', () => {
  expect(canEnlarge({ width: 1000, height: 1200 }, 4)).toBe(true)
  expect(canEnlarge(PHOTO, 2)).toBe(true)
  expect(canEnlarge(PHOTO, 4)).toBe(false)
  expect(canEnlarge({ width: 5000, height: 10 }, 2)).toBe(false)
  expect(enlargementPrice({ width: 1000, height: 1000 }, 2)).toBeCloseTo(0.004)
})
