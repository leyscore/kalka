import type { Tool } from './types'

export interface EditorToolDef {
  key: Tool
  label: string
  shortcut: string
  flyout?: Tool[]
}

const SHAPES: Tool[] = ['RECTANGLE', 'LINE', 'ARROW', 'ELLIPSE', 'POLYGON', 'STAR', 'SHAPE_BUILDER']
const DRAWN_BY_HAND: Tool[] = ['PEN', 'PENCIL', 'VARIABLE_WIDTH']

export const EDITOR_TOOLS: EditorToolDef[] = [
  { key: 'SELECT', label: 'Move', shortcut: 'V', flyout: ['SELECT', 'HAND', 'SCALE'] },
  { key: 'FRAME', label: 'Frame', shortcut: 'F', flyout: ['FRAME', 'SECTION'] },
  { key: 'RECTANGLE', label: 'Rectangle', shortcut: 'R', flyout: [...SHAPES, ...DRAWN_BY_HAND] },
  { key: 'TEXT', label: 'Text', shortcut: 'T' }
]

export const TOOL_SHORTCUTS: Partial<Record<string, Tool>> = {
  KeyV: 'SELECT',
  KeyK: 'SCALE',
  KeyF: 'FRAME',
  KeyS: 'SECTION',
  KeyR: 'RECTANGLE',
  KeyO: 'ELLIPSE',
  KeyL: 'LINE',
  'Shift+KeyL': 'ARROW',
  KeyT: 'TEXT',
  KeyP: 'PEN',
  'Shift+KeyP': 'PENCIL',
  'Shift+KeyM': 'SHAPE_BUILDER',
  'Shift+KeyW': 'VARIABLE_WIDTH',
  KeyH: 'HAND'
}
