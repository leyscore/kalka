/** A layer's fields that say one thing for each of its corners or sides, clockwise from the top. */

const CORNERS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const
const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const

export const CORNER_RADII = CORNERS.map((corner) => `${corner}Radius` as const)
export const PADDINGS = SIDES.map((side) => `padding${side}` as const)
