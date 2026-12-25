import { invert, mapValues } from 'es-toolkit/object'
import { upperFirst } from 'es-toolkit/string'

import type { Tool } from './types'

/** The key of each tool that has one, in the order the shortcuts panel lists them. */
const TOOL_KEYS: Partial<Record<Tool, string>> = {
  SELECT: 'V',
  SCALE: 'K',
  FRAME: 'F',
  SECTION: 'S',
  RECTANGLE: 'R',
  ELLIPSE: 'O',
  LINE: 'L',
  ARROW: 'Shift+L',
  TEXT: 'T',
  PEN: 'P',
  PENCIL: 'Shift+P',
  SHAPE_BUILDER: 'Shift+M',
  VARIABLE_WIDTH: 'Shift+W',
  CONNECT: 'X',
  HAND: 'H'
}

/** The tool each key picks, by the key's place on the keyboard: `Shift+KeyL` is the arrow. */
export const TOOL_SHORTCUTS: Partial<Record<string, Tool>> = invert(
  mapValues(TOOL_KEYS, (key = '') => key.replace(/.$/, 'Key$&'))
)

/** A toolbar button for a tool, which `others` share when it opens a menu. */
function button(key: Tool, others: Tool[] = [], label = upperFirst(key.toLowerCase())) {
  const flyout = others.length > 0 ? [key, ...others] : undefined
  return { key, label, shortcut: TOOL_KEYS[key] ?? '', flyout }
}

export type EditorToolDef = ReturnType<typeof button>

export const EDITOR_TOOLS = [
  button('SELECT', ['HAND', 'SCALE'], 'Move'),
  button('FRAME', ['SECTION']),
  button('RECTANGLE', ['LINE', 'ARROW', 'ELLIPSE', 'POLYGON', 'STAR', 'SHAPE_BUILDER']),
  button('PEN', ['PENCIL', 'VARIABLE_WIDTH']),
  button('TEXT'),
  button('CONNECT', [], 'Link screens')
]
