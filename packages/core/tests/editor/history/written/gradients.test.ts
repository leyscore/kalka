import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { setupDrawing } from '#core-tests/helpers/drawn-page'

import type { Fill, SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import { gradientPoint } from '@kalka/scene-graph/gradient'

const STOPS = '<stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/>'
const shared = `<linearGradient id="g">${STOPS}</linearGradient>`
const fixed = `<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="10" y1="0" x2="30" y2="0">${STOPS}</linearGradient>`

/** Where a linear gradient starts and ends in the unit square of its layer. */
function ends(fill: Fill | undefined) {
  const transform = expectDefined(fill?.gradientTransform, 'gradient')
  return [0, 1].flatMap((x) => {
    const point = gradientPoint(transform, { x, y: 0.5 })
    return [point.x, point.y].map((value) => Math.round(value * 100) / 100)
  })
}

const recolored = (paint: Fill): Fill => ({
  ...paint,
  gradientStops: paint.gradientStops?.map((stop, at) =>
    at === 0 ? { ...stop, color: { ...parseColor('#00ff00'), a: 0.5 } } : stop
  )
})

function setup(...drawing: Parameters<typeof setupDrawing>) {
  const { editor, layer, edit, ...rest } = setupDrawing(...drawing)
  const change = (name: string, changes: Partial<SceneNode>) =>
    edit(() => editor.updateNodeWithUndo(layer(name).id, changes, 'Edit'))
  return { editor, layer, change, ...rest }
}

describe('the gradients of an SVG in a page', () => {
  test.each([
    ['a browser', `url("#g")`],
    ['a page', 'url(#g)'],
    ['a page with a color to fall back on', `url('#g') red`]
  ])('are the fill of a shape as %s names them', (_, name) => {
    const { layer } = setup(
      `${shared}<rect width="20" height="10" style='fill:${name.replaceAll("'", '')}'/>`
    )
    expect(layer('rect').fills).toMatchObject([
      { type: 'GRADIENT_LINEAR', gradientStops: [{}, {}] }
    ])
    expect(ends(layer('rect').fills[0])).toEqual([0, 0, 1, 0])
  })

  test('turn with a shape, and lie on it as written', () => {
    const shape = 'x="10" y="10" width="40" height="20" transform="rotate(40)"'
    const { layer } = setup(
      `${fixed}<linearGradient id="box">${STOPS}</linearGradient><rect ${shape} fill="url(#box)"/><rect ${shape} fill="url(#g)"/>`
    )
    expect(ends(layer('rect').fills[0])).toEqual([0, 0, 1, 0])
    expect(ends(layer('rect', 1).fills[0])).toEqual([0, -0.5, 0.5, -0.5])
  })

  test('paint strokes, straight lines and texts', () => {
    const { layer } = setup(
      `${fixed}${shared.replace('"g"', '"box"')}<line x1="10" y1="50" x2="50" y2="50" stroke="url(#g)"/><circle r="9" fill="none" stroke="url(#box)"/><text x="10" y="80" fill="url(#box)">Words</text>`
    )
    expect(ends(layer('line').strokes[0])).toEqual([0, -50, 0.5, -50])
    expect(layer('circle').strokes).toMatchObject([{ type: 'GRADIENT_LINEAR', weight: 1 }])
    expect(ends(layer('Words').fills[0])).toEqual([0, 0, 1, 0])
  })

  test('give way to the color after a name that nothing has', () => {
    const { layer } = setup('<rect id="gone" width="9" height="9" fill="url(#no) red"/>')
    expect(layer('gone').fills).toMatchObject([{ type: 'SOLID', color: parseColor('red') }])
  })

  test('change in their own stops', () => {
    const { change, layer } = setup(`${shared}<rect width="20" height="10" fill="url(#g)"/>`)
    const code = change('rect', { fills: layer('rect').fills.map(recolored) })
    expect(code).toBe(
      `<linearGradient id="g"><stop offset="0" stop-color="#00FF00" stop-opacity="0.5"/><stop offset="1" stop-color="blue"/></linearGradient><rect width="20" height="10" fill="url(#g)"/>`
    )
  })

  test.each([
    ['another shape', '<circle r="5" fill="url(#g)"/>', undefined],
    ['a rule of the page', '', { css: 'p{background:url(#g)}' }],
    ['a gradient that takes after it', '<linearGradient id="h" href="#g"/>', undefined]
  ])('stay as they are for %s', (_, other, page) => {
    const { change, layer } = setup(
      `${shared}<rect width="20" height="10" fill="url(#g)"/>${other}`,
      undefined,
      page
    )
    const code = change('rect', { fills: layer('rect').fills.map(recolored) })
    expect(code).toContain(shared)
    expect(code).toContain(other)
    expect(code).toContain('<rect width="20" height="10" fill="url(#gradient-1)"/>')
    // The transparency of a stop is said once.
    expect(code).toContain('stop-color="#00FF00" stop-opacity="0.5"')
  })

  test('are faded by the shape alone', () => {
    const { change, layer } = setup(
      `${shared}<rect width="20" height="10" fill="red"/><g fill="url(#g)"><circle r="5"/></g>`
    )
    const [gradient] = layer('circle').fills
    const code = change('rect', { fills: [{ ...gradient, opacity: 0.5 }] })
    expect(code).toContain('fill-opacity="0.5"')
    expect(code).not.toContain('stop-opacity')
  })

  test('go along with a shape, though they are fixed in the drawing', () => {
    const rect = '<rect x="10" y="10" width="20" height="10" fill="url(#g)"/>'
    const { change } = setup(`${fixed}${rect}`)
    expect(change('rect', { x: 15 })).toContain(rect.replace('/>', ' transform="translate(5)"/>'))
    const grown = change('rect', { width: 40 })
    expect(grown).toContain('gradientTransform="matrix(2 0 0 1 -10 0)"')
    expect(grown).toContain('width="40"')
  })

  test('grow apart from a shape that keeps its size', () => {
    const { change } = setup(
      `${fixed}<rect x="10" y="10" width="20" height="10" fill="url(#g)"/><circle r="5" fill="url(#g)"/>`
    )
    const code = change('rect', { width: 40 })
    expect(code).toContain(fixed)
    expect(code).toContain(
      '<linearGradient href="#g" gradientTransform="matrix(2 0 0 1 -10 0)" id="gradient-1"/>'
    )
  })

  test('say what is past their ends and where a circle starts, and change there', () => {
    const circle = `<radialGradient id="g" spreadMethod="reflect" cx="0.5" cy="0.5" r="0.5" fx="0.25">${STOPS}</radialGradient>`
    const { change, layer } = setup(`${circle}<rect width="20" height="10" fill="url(#g)"/>`)
    const [fill] = layer('rect').fills
    const gradientFocus = { x: 0.25, y: 0.5, radius: 0 }
    expect(fill).toMatchObject({ gradientSpread: 'REFLECT', gradientFocus })
    expect(change('rect', { fills: [{ ...fill, gradientSpread: 'REPEAT' }] })).toContain(
      circle.replace('reflect', 'repeat')
    )
    const moved = { ...fill, gradientFocus: { x: 0.5, y: 0.75, radius: 0.1 } }
    const code = change('rect', { fills: [moved] })
    expect(code).toContain('fx="0.5" fy="0.75" fr="0.1"')
    expect(code).toContain('spreadMethod="reflect"')
  })

  test('are faded once when their stops, ends and start change too', () => {
    const { change, layer } = setup(
      `<radialGradient id="g" fx="0.25">${STOPS}</radialGradient><rect width="20" height="10" fill="url(#g)" fill-opacity="0.5"/>`
    )
    const [fill] = layer('rect').fills
    const gradientFocus = { x: 0.75, y: 0.5, radius: 0 }
    const gradientStops = fill.gradientStops?.toReversed()
    const faded = { ...fill, gradientStops, gradientFocus, gradientSpread: 'REPEAT' } as const
    const code = change('rect', { fills: [{ ...faded, opacity: 0.4 }] })
    expect(code).toContain('fill-opacity="0.4"')
    expect(code).not.toContain('stop-opacity')
    expect(layer('rect').fills).toMatchObject([{ opacity: 0.4, gradientFocus }])
  })

  test('lie on a skewed shape as its layer has them', () => {
    const { change, layer } = setup(
      `${shared}<rect width="20" height="20" transform="skewX(45)" fill="url(#g)"/>`
    )
    const [fill] = layer('rect').fills
    const upside = {
      ...fill,
      gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    }
    const code = change('rect', { fills: [upside] })
    // Its box is twice as wide as the shape is, and leans the other way in its own axes.
    expect(code).toContain('gradientTransform="matrix(2 0 -1 1 0 0)"')
  })
})
