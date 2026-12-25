import { describe, expect, test } from 'bun:test'

import { glide, GLIDE_MARGIN, GLIDE_STRETCH } from '#vue/canvas/dom-scene/glide'

const VIEW = { panX: 0, panY: 0, zoom: 1, width: 1000, height: 800 }
/** Artboards as far as one can pan. */
const ENDLESS = { x: -1e6, y: -1e6, width: 2e6, height: 2e6 }

describe('a drawing moved to another view', () => {
  test('goes with the pan, as far as it was drawn past the screen', () => {
    expect(glide(VIEW, { ...VIEW, panX: 100.5 }, ENDLESS)).toEqual({
      x: 100.5 - GLIDE_MARGIN,
      y: -GLIDE_MARGIN,
      scale: 1
    })
    expect(glide(VIEW, { ...VIEW, panX: GLIDE_MARGIN }, ENDLESS)).not.toBeNull()
    expect(glide(VIEW, { ...VIEW, panX: GLIDE_MARGIN + 1 }, ENDLESS)).toBeNull()
    expect(glide(VIEW, { ...VIEW, panY: -GLIDE_MARGIN - 1 }, ENDLESS)).toBeNull()
  })

  test('goes anywhere while it holds all there is to see', () => {
    const page = { x: 100, y: 100, width: 300, height: 300 }
    expect(glide(VIEW, { ...VIEW, panX: 600, panY: -5000 }, page)).not.toBeNull()
    expect(glide(VIEW, { ...VIEW, panX: 600 }, null)).not.toBeNull()
    // Its left part was too far out to be drawn.
    const wide = { x: -900, y: 100, width: 1300, height: 300 }
    expect(glide(VIEW, { ...VIEW, panX: 600 }, wide)).toBeNull()
  })

  test('keeps every point of the canvas in its place through a zoom', () => {
    const drawn = { ...VIEW, panX: 40, panY: -30, zoom: 0.5 }
    const view = { ...VIEW, panX: 10, panY: 20, zoom: 0.55 }
    const place = glide(drawn, view, ENDLESS)
    if (!place) throw new Error('It was drawn far enough for this zoom.')
    const onDrawing = drawn.panX + 300 * drawn.zoom + GLIDE_MARGIN
    expect(place.x + onDrawing * place.scale).toBeCloseTo(view.panX + 300 * view.zoom)
  })

  test('is not stretched for long, nor kept for a screen of another size', () => {
    expect(glide(VIEW, { ...VIEW, zoom: GLIDE_STRETCH }, null)).not.toBeNull()
    expect(glide(VIEW, { ...VIEW, zoom: GLIDE_STRETCH + 0.01 }, null)).toBeNull()
    expect(glide(VIEW, { ...VIEW, zoom: 1 / GLIDE_STRETCH - 0.01 }, null)).toBeNull()
    expect(glide(VIEW, { ...VIEW, width: 900 }, null)).toBeNull()
  })
})
