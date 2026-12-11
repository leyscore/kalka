import { describe, expect, test } from 'bun:test'

import { fitViewport } from '#core/editor'

describe('fitViewport', () => {
  test('a page larger than the view is shrunk to fit, centered, with room around it', () => {
    const view = fitViewport(
      { x: 0, y: 0, width: 16_000, height: 10_000 },
      { width: 1000, height: 800 }
    )
    expect(view.zoom).toBeCloseTo(1000 / 16_160)
    // The page's middle lies at the view's middle.
    expect(view.panX + 8000 * view.zoom).toBeCloseTo(500)
    expect(view.panY + 5000 * view.zoom).toBeCloseTo(400)
  })

  test('a page smaller than the view stays at 100 %, or as close as asked', () => {
    const bounds = { x: 100, y: 50, width: 200, height: 100 }
    expect(fitViewport(bounds, { width: 1000, height: 800 }).zoom).toBe(1)
    expect(fitViewport(bounds, { width: 1000, height: 800 }, 4).zoom).toBeCloseTo(1000 / 360)
  })
})
