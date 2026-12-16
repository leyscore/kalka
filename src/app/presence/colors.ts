import type { Color } from '@kalka/scene-graph/primitives'

/**
 * Colors for a second agent and on, so several agents at once read apart on the canvas and in
 * the chat. None is close to the editor's blue accent, which marks selection.
 */
export const AGENT_COLORS = [
  { r: 0.05, g: 0.62, b: 0.53, a: 1 },
  { r: 0.84, g: 0.2, b: 0.45, a: 1 },
  { r: 0.9, g: 0.55, b: 0, a: 1 },
  { r: 0.45, g: 0.6, b: 0.1, a: 1 },
  { r: 0.55, g: 0.36, b: 0.85, a: 1 },
  { r: 0.6, g: 0.4, b: 0.25, a: 1 }
] as const satisfies readonly Color[]

/** Colors closer than this per channel read as the same one at a glance. */
const SAME_COLOR = 0.12

function near(a: Color, b: Color): boolean {
  return (
    Math.abs(a.r - b.r) < SAME_COLOR &&
    Math.abs(a.g - b.g) < SAME_COLOR &&
    Math.abs(a.b - b.b) < SAME_COLOR
  )
}

/** The first agent color unlike every color in `taken`; once all are used, they cycle. */
export function pickAgentColor(taken: readonly Color[]): Color {
  const free = AGENT_COLORS.find((color) => !taken.some((used) => near(color, used)))
  return free ?? AGENT_COLORS[taken.length % AGENT_COLORS.length]
}
