import { colorToHex } from '../color'
import {
  IDENTITY_GRADIENT_TRANSFORM,
  applyGradientTransform,
  invertGradientTransform
} from '../gradient'
import type { Fill, GradientTransform } from '../types'

/** The unit square is a pixel wide in the drawing, so its coordinates keep six decimals. */
const num = (value: number) => String(Math.round(value * 1e6) / 1e6)

/** The quadrants of gradient space around its center, as signs along its axes. */
const QUADRANTS = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1]
] as const

/** How far from its center, along gradient space's axes, a gradient must reach to cover the layer. */
function reachOf(transform: GradientTransform): number {
  const corners = [0, 1].flatMap((x) =>
    [0, 1].map((y) => applyGradientTransform(transform, { x, y }))
  )
  return (
    Math.max(1, ...corners.flatMap(({ x, y }) => [Math.abs(x - 0.5), Math.abs(y - 0.5)])) * 1.05
  )
}

/**
 * A diamond gradient, which CSS has no function for, as an SVG background image. The distance a
 * diamond measures is linear inside each quadrant around its center, so four linear gradients
 * draw it exactly. The image is drawn on a unit square stretched over the layer, whatever its
 * size, and its quadrants meet without a seam: `crispEdges` gives each pixel to one of them.
 */
export function diamondGradientToCSS(fill: Fill): string | undefined {
  const stops = fill.gradientStops ?? []
  if (stops.length === 0) return undefined
  const transform = fill.gradientTransform ?? IDENTITY_GRADIENT_TRANSFORM
  const reach = reachOf(transform)
  const { m00, m01, m02, m10, m11, m12 } = invertGradientTransform(transform)
  const colors = stops
    .map(({ color, position }) => {
      const hex = colorToHex({ ...color, a: 1 })
      const opacity = color.a * fill.opacity
      const alpha = opacity < 1 ? ` stop-opacity='${num(opacity)}'` : ''
      return `<stop offset='${num(position)}' stop-color='${hex}'${alpha}/>`
    })
    .join('')
  const quadrants = QUADRANTS.map(([sx, sy], index) => {
    const end = `x2='${0.5 + sx * 0.25}' y2='${0.5 + sy * 0.25}'`
    // The first holds the stops; the others take them from it.
    const from = index === 0 ? '' : " href='#q0'"
    return (
      `<linearGradient id='q${index}' gradientUnits='userSpaceOnUse' x1='.5' y1='.5' ${end}${from}>` +
      `${index === 0 ? colors : ''}</linearGradient>` +
      `<path fill='url(#q${index})' d='M.5 .5h${num(sx * reach)}v${num(sy * reach)}h${num(-sx * reach)}z'/>`
    )
  }).join('')
  const matrix = [m00, m10, m01, m11, m02, m12].map(num).join(' ')
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' width='100%' height='100%' viewBox='0 0 1 1' preserveAspectRatio='none'>" +
    `<g transform='matrix(${matrix})' shape-rendering='crispEdges'>${quadrants}</g></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}
