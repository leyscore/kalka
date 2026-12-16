import { afterEach, expect, test } from 'bun:test'

import { ALL_TOOLS, CORE_TOOLS, isToolExposed } from '@kalka/core/tools'

import { configurableAITools, enabledAIToolDefinitions } from '@/app/ai/tools/catalog'
import { aiToolOverrides, disabledAITools } from '@/app/ai/tools/preferences'
import { configurableMCPTools, disabledMCPTools } from '@/app/automation/mcp/preferences'
import { toolRuntime } from '@/app/automation/tool-access/runtime'
import { useToolAccessSettings } from '@/app/automation/tool-access/settings/use'

const originalAI = aiToolOverrides.value
const originalMCP = disabledMCPTools.value
const originalCatalog = configurableMCPTools.value

afterEach(() => {
  aiToolOverrides.value = originalAI
  disabledMCPTools.value = originalMCP
  configurableMCPTools.value = originalCatalog
  useToolAccessSettings().selectTarget('ai')
})

test('AI catalog includes exposed extended tools while preserving compact defaults', () => {
  expect(configurableAITools.map((tool) => tool.name)).toEqual(
    ALL_TOOLS.filter((tool) => isToolExposed(tool, 'ai')).map((tool) => tool.name)
  )
  const defaults = enabledAIToolDefinitions({}).map((tool) => tool.name)
  for (const tool of CORE_TOOLS) {
    if (isToolExposed(tool, 'ai')) expect(defaults).toContain(tool.name)
  }
  expect(defaults).toContain('get_components')
  expect(defaults).toContain('list_libraries')
  expect(defaults).toContain('insert_library_component')
  expect(defaults).not.toContain('create_shape')
  expect(enabledAIToolDefinitions({ create_shape: true }).map((tool) => tool.name)).toContain(
    'create_shape'
  )
  expect(
    enabledAIToolDefinitions({ get_components: false }).map((tool) => tool.name)
  ).not.toContain('get_components')
  expect(enabledAIToolDefinitions({ unknown_tool: true }).map((tool) => tool.name)).not.toContain(
    'unknown_tool'
  )
})

test('target switching, bulk changes and reset preserve independent permissions', () => {
  aiToolOverrides.value = {}
  disabledMCPTools.value = ['create_shape']
  const access = useToolAccessSettings()
  access.selectTarget('ai')
  expect(access.disabled.value).toContain('create_shape')
  access.disabled.value = access.disabled.value.filter((name) => name !== 'create_shape')
  expect(disabledAITools.value).not.toContain('create_shape')
  expect(disabledMCPTools.value).toEqual(['create_shape'])
  access.selectTarget('mcp')
  access.reset()
  expect(disabledMCPTools.value).toEqual([])
  expect(disabledAITools.value).not.toContain('create_shape')
  access.disabled.value = ['find_nodes']
  access.selectTarget('ai')
  access.reset()
  expect(aiToolOverrides.value).toEqual({})
  expect(disabledAITools.value).toContain('create_shape')
  expect(disabledMCPTools.value).toEqual(['find_nodes'])
})

test('disabling all AI tools is preserved and does not change MCP access', () => {
  const access = useToolAccessSettings()
  access.selectTarget('ai')
  access.disabled.value = configurableAITools.map((tool) => tool.name)
  expect(enabledAIToolDefinitions(aiToolOverrides.value)).toEqual([])
})

test('the packaged renderer excludes blocked scripts from both catalogs without changing preferences', () => {
  const desktop = toolRuntime(true, 'kalka-app:')
  const disabled = ['node_resize', 'eval']
  expect(desktop.disabledForRuntime(disabled)).toEqual(['node_resize', 'eval', 'use_figma'])
  expect(disabled).toEqual(['node_resize', 'eval'])
  for (const name of ['eval', 'use_figma']) {
    expect(desktop.runtimeSupportsTool(name)).toBe(false)
    expect(toolRuntime(true, 'http:').runtimeSupportsTool(name)).toBe(true)
    expect(toolRuntime(false, 'https:').runtimeSupportsTool(name)).toBe(true)
  }
  expect(desktop.runtimeSupportsTool('render')).toBe(true)
  expect(desktop.runtimeSupportsTool('write_html')).toBe(true)
})
