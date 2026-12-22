import * as v from 'valibot'

import { ALL_TOOLS, isAtomicTool, isToolExposed, type ToolDef } from '@kalka/core/tools'

/** What a browser's own agent may do: nothing, look at the document, or change it too. */
export type WebMCPMode = 'off' | 'inspect' | 'edit'

const mode = v.fallback(v.picklist(['off', 'inspect', 'edit'] satisfies WebMCPMode[]), 'off')

/** The mode a stored value says; anything else is off. */
export const resolveWebMCPMode = (value: unknown): WebMCPMode => v.parse(mode, value)

/** Whether a tool leaves the document alone, or changes it in one step that cannot stop midway. */
const isAllOrNothing = (tool: ToolDef) => isAtomicTool(tool) || tool.execution.mutation === 'none'

export function getWebMCPTools(access: WebMCPMode, tools: readonly ToolDef[] = ALL_TOOLS) {
  if (access === 'off') return []
  const allowed = access === 'edit' ? tools : tools.filter((tool) => !tool.mutates)
  return allowed.filter((tool) => isAllOrNothing(tool) && isToolExposed(tool, 'webmcp'))
}
