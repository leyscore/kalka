import type { Tool } from '@kalka/core/editor'

/** The tools that do not draw; every other tool draws, with a crosshair. */
const NON_DRAWING_CURSORS: Partial<Record<Tool, string>> = {
  SELECT: 'default',
  SCALE: 'default',
  SHAPE_BUILDER: 'default',
  HAND: 'grab',
  TEXT: 'text'
}

/** The CSS cursor of the canvas for a tool; `override` wins, for a handle under the pointer. */
export function toolCursor(tool: Tool, override?: string | null): string {
  return override || (NON_DRAWING_CURSORS[tool] ?? 'crosshair')
}
