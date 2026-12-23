import type { Color, Fill } from '@kalka/scene-graph'

const plain = (r: number, g: number, b: number): Fill[] => {
  const color: Color = { r, g, b, a: 1 }
  return [{ type: 'SOLID', color, opacity: 1, visible: true }]
}

/** The colors that prototype tests tell screens and buttons apart by, to hand to `evaluate`. */
export const SCREEN_FILLS = {
  white: plain(1, 1, 1),
  sand: plain(0.95, 0.9, 0.8),
  blue: plain(0.1, 0.4, 1)
}
