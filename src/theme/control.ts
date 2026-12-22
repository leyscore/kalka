/** The three heights of the kit's controls: a row's height, and the side of a square button. */
const CONTROL_SIZES = {
  xs: { row: 'h-6', square: 'size-6' },
  sm: { row: 'h-7', square: 'size-7' },
  md: { row: 'h-8', square: 'size-8' }
} as const

export type ControlSize = keyof typeof CONTROL_SIZES
export default CONTROL_SIZES
