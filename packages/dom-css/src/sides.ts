/** The sides of a box in the order a shorthand gives them. */
export const SIDES = ['top', 'right', 'bottom', 'left'] as const

/** The longhands of a property CSS keeps per side: `padding-top` and so on. */
export const perSide = (property: string) => SIDES.map((side) => `${property}-${side}`)
