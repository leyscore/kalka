import type { Vector } from '../primitives'

const FEWEST_SIDES = 3

/**
 * Corners of a polygon or star that fills its layer's box, clockwise from the top. A star's odd
 * corners are its notches, `starInnerRadius` of the way out from the center.
 */
export function polygonVertices(node: {
  width: number
  height: number
  pointCount: number
  type: string
  starInnerRadius: number
}): Vector[] {
  const radiusX = node.width / 2
  const radiusY = node.height / 2
  const points = Math.max(FEWEST_SIDES, node.pointCount)
  const star = node.type === 'STAR'
  const corners = star ? points * 2 : points

  return Array.from({ length: corners }, (_, index) => {
    const reach = star && index % 2 === 1 ? node.starInnerRadius : 1
    const angle = -Math.PI / 2 + (2 * Math.PI * index) / corners
    return {
      x: radiusX + radiusX * reach * Math.cos(angle),
      y: radiusY + radiusY * reach * Math.sin(angle)
    }
  })
}
