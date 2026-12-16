import { ALL_TOOLS, CORE_TOOLS, isToolExposed, toolChangesDocument } from '@kalka/core/tools'

import { runtimeSupportsTool } from '@/app/automation/tool-access/runtime'
import type { ToolAccessEntry } from '@/app/automation/tool-access/types'

/** Preserve the compact shipped tool set as defaults, not as an availability restriction. */
const defaultNames = new Set([
  ...CORE_TOOLS.map((tool) => tool.name),
  'get_components',
  'list_libraries',
  'search_library_components',
  'insert_library_component',
  'get_metadata',
  'get_variable_defs',
  'search_design_system',
  'use_figma',
  // The design process sets up variables and components before composing screens.
  'list_variables',
  'create_collection',
  'create_variable',
  'create_page',
  'create_component',
  'create_instance',
  'combine_as_variants'
])

export const aiToolDefinitions = ALL_TOOLS.filter((tool) => isToolExposed(tool, 'ai'))

export const configurableAITools: ToolAccessEntry[] = aiToolDefinitions
  .filter((tool) => runtimeSupportsTool(tool.name))
  .map((tool) => ({
    name: tool.name,
    description: tool.description,
    effect: toolChangesDocument(tool) ? 'write' : 'read'
  }))

export function isAIToolEnabled(name: string, overrides: Readonly<Record<string, boolean>>) {
  return runtimeSupportsTool(name) && (overrides[name] ?? defaultNames.has(name))
}

export function enabledAIToolDefinitions(overrides: Readonly<Record<string, boolean>>) {
  return aiToolDefinitions.filter((tool) => isAIToolEnabled(tool.name, overrides))
}
