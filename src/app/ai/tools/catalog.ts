import { ALL_TOOLS, CORE_TOOLS, isToolExposed, toolChangesDocument } from '@kalka/core/tools'

import { runtimeSupportsTool } from '@/app/automation/tool-access/runtime'
import type { ToolAccessEntry } from '@/app/automation/tool-access/types'

/**
 * What an agent has until Settings says otherwise: enough for most requests, in a list short
 * enough to be read with each of them.
 */
const usualTools = new Set([
  ...CORE_TOOLS.map(({ name }) => name),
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
  .map((tool) => {
    const { name, description } = tool
    return { name, description, effect: toolChangesDocument(tool) ? 'write' : 'read' }
  })

/** The tools turned on or off by hand, by name. */
type ToolOverrides = Readonly<Record<string, boolean>>

export const isAIToolEnabled = (name: string, overrides: ToolOverrides): boolean =>
  runtimeSupportsTool(name) && (overrides[name] ?? usualTools.has(name))

export const enabledAIToolDefinitions = (overrides: ToolOverrides) =>
  aiToolDefinitions.filter(({ name }) => isAIToolEnabled(name, overrides))
