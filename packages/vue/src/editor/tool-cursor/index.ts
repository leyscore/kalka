import type { Tool } from '@kalka/core/editor'

import { POINTER_CURSOR } from '#vue/shared/input/cursors'

/** The tools that do not draw; every other tool draws, with a crosshair. */
const NON_DRAWING_CURSORS: Partial<Record<Tool, string>> = {
  SELECT: POINTER_CURSOR,
  SCALE: POINTER_CURSOR,
  SHAPE_BUILDER: POINTER_CURSOR,
  HAND: 'grab',
  TEXT: 'text'
}

/** The CSS cursor of the canvas for a tool; `override` wins, for a handle under the pointer. */
export function toolCursor(tool: Tool, override?: string | null): string {
  return override || (NON_DRAWING_CURSORS[tool] ?? 'crosshair')
}
