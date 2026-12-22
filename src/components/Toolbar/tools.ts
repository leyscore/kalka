import { computed } from 'vue'

import { TOOL_SHORTCUTS, type EditorToolDef, type Tool } from '@kalka/core/editor'
import { formatShortcut, useToolMessages } from '@kalka/vue'

type ToolMessage = keyof ReturnType<typeof useToolMessages>['value']

const TOOL_MESSAGES: Record<Tool, ToolMessage> = {
  SELECT: 'move',
  SCALE: 'scale',
  HAND: 'hand',
  FRAME: 'frame',
  SECTION: 'section',
  RECTANGLE: 'rectangle',
  ELLIPSE: 'ellipse',
  LINE: 'line',
  ARROW: 'arrow',
  POLYGON: 'polygon',
  STAR: 'star',
  SHAPE_BUILDER: 'shapeBuilder',
  PEN: 'pen',
  PENCIL: 'pencil',
  VARIABLE_WIDTH: 'variableWidth',
  TEXT: 'text'
}

/** Each tool's name in the app's language. */
export function useToolNames() {
  const messages = useToolMessages()
  return computed(() => (tool: Tool) => messages.value[TOOL_MESSAGES[tool]])
}

/** The binding of each tool, such as `Shift+KeyL` for arrows. */
const TOOL_BINDINGS = new Map(
  Object.entries(TOOL_SHORTCUTS).map(([binding, tool]) => [tool, binding])
)

/** The key a tool answers to, as people read it; the shapes without one have none. */
export function toolKey(tool: Tool): string | undefined {
  return formatShortcut(TOOL_BINDINGS.get(tool)?.replace('Shift', 'SHIFT').replace('Key', ''))
}

/** The tools a line sets apart from those above them in their menu: drawing by hand, after shapes. */
export const TOOLS_AFTER_LINE: ReadonlySet<Tool> = new Set(['PEN'])

const VIEWING_TOOLS: ReadonlySet<Tool> = new Set(['SELECT', 'HAND'])

/** Whether a button only looks at the design, itself or through a tool in its group. */
export function isViewingTool({ key, flyout = [] }: EditorToolDef): boolean {
  return [key, ...flyout].some((tool) => VIEWING_TOOLS.has(tool))
}
