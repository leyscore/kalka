import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { effectScope, nextTick, ref } from 'vue'

import { ALL_TOOLS, CORE_TOOLS, isToolExposed } from '@kalka/core/tools'

import { configurableAITools, enabledAIToolDefinitions } from '@/app/ai/tools/catalog'
import { aiToolOverrides, disabledAITools } from '@/app/ai/tools/preferences'
import { configurableMCPTools, disabledMCPTools } from '@/app/automation/mcp/preferences'
import { toolRuntime } from '@/app/automation/tool-access/runtime'
import { useToolAccess } from '@/app/automation/tool-access/settings/list'
import { useToolAccessSettings } from '@/app/automation/tool-access/settings/use'

const named = (tools: readonly { name: string }[]) => tools.map(({ name }) => name)

describe('the list of tools', () => {
  const tool = (name: string, description: string, effect: 'read' | 'write') => ({
    name,
    description,
    effect,
    availability: 'default' as const,
    capabilities: [],
    enabled: true
  })
  const ALL = [
    tool('list_layers', 'Reads the layers', 'read'),
    tool('list_colors', 'Reads the variables', 'read'),
    tool('move', 'Moves a layer', 'write')
  ]

  function listed(off: string[] = []) {
    const tools = ref(ALL)
    const disabled = ref(off)
    return { tools, disabled, list: useToolAccess(tools, disabled) }
  }

  test('counts the tools that are on, and says which groups are on in part', () => {
    const { tools, disabled, list } = listed(['list_layers'])
    const seen = () => [
      list.enabledCount.value,
      ...list.groups.value.map(({ enabled, state }) => (enabled ? state : 'off'))
    ]
    expect(seen()).toEqual([2, 'mixed', 'idle'])
    list.setToolEnabled('move', false)
    expect(seen()).toEqual([1, 'mixed', 'off'])
    disabled.value = []
    expect(seen()).toEqual([3, 'idle', 'idle'])
    tools.value = []
    expect(seen()).toEqual([0, 'off', 'off'])
  })

  test('switches a whole group, whatever the search shows, and no other tool', () => {
    const { disabled, list } = listed(['list_layers', 'gone_since'])
    list.search.value = '  VARIABLES '
    expect(named(list.visibleTools.value)).toEqual(['list_colors'])
    list.inspectionEnabled.value = false
    expect(disabled.value).toEqual(['list_layers', 'gone_since', 'list_colors'])
    list.setGroupEnabled('read', true)
    // A tool this version does not have stays off for the day it is back.
    expect(disabled.value).toEqual(['gone_since'])
    list.modificationEnabled.value = false
    expect(disabled.value).toEqual(['gone_since', 'move'])
  })

  test('unfolds its groups for a search, and shows in each what it finds', async () => {
    const scope = effectScope()
    const list = scope.run(() => useToolAccess(ref(ALL), ref([])))
    if (!list) throw new Error('The list did not open')
    const found = () => list.groups.value.map(({ tools }) => named(tools))
    expect(found()).toEqual([['list_layers', 'list_colors'], ['move']])
    list.expanded.value = { read: false, write: false }
    list.search.value = 'variables'
    await nextTick()
    expect(list.expanded.value).toEqual({ read: true, write: true })
    expect(found()).toEqual([['list_colors'], []])
    list.search.value = 'nothing like it'
    expect(list.visibleTools.value).toEqual([])
    scope.stop()
  })
})

describe("the agent's tools", () => {
  const given = (overrides: Record<string, boolean>) => named(enabledAIToolDefinitions(overrides))

  test('can all be chosen, and start as the short list plus the libraries', () => {
    const shown = ALL_TOOLS.filter((tool) => isToolExposed(tool, 'ai'))
    expect(named(configurableAITools)).toEqual(named(shown))
    expect(given({})).toEqual(
      expect.arrayContaining([
        ...named(CORE_TOOLS.filter((tool) => isToolExposed(tool, 'ai'))),
        'get_components',
        'list_libraries',
        'insert_library_component'
      ])
    )
  })

  test('are its own choice over the defaults, tool by tool', () => {
    const usual = given({})
    expect(usual).not.toContain('create_shape')
    expect(given({ create_shape: true, no_such_tool: true }).sort()).toEqual(
      [...usual, 'create_shape'].sort()
    )
    expect(given({ get_components: false })).toEqual(
      usual.filter((name) => name !== 'get_components')
    )
  })
})

describe('the tools page', () => {
  let before: [typeof aiToolOverrides.value, string[], typeof configurableMCPTools.value]
  beforeEach(() => {
    before = [aiToolOverrides.value, disabledMCPTools.value, configurableMCPTools.value]
    aiToolOverrides.value = {}
    disabledMCPTools.value = []
  })
  afterEach(() => {
    ;[aiToolOverrides.value, disabledMCPTools.value, configurableMCPTools.value] = before
    useToolAccessSettings().selectTarget('ai')
  })

  test('has a choice for the agent and one for the apps, each reset alone', () => {
    const page = useToolAccessSettings()
    page.selectTarget('mcp')
    page.disabled.value = ['find_nodes']
    page.selectTarget('ai')
    const usual = page.disabled.value
    expect(usual).toContain('create_shape')
    page.disabled.value = usual.filter((name) => name !== 'create_shape')
    expect(disabledAITools.value).not.toContain('create_shape')
    expect(disabledMCPTools.value).toEqual(['find_nodes'])

    page.selectTarget('mcp')
    page.reset()
    expect(page.disabled.value).toEqual([])
    expect(disabledAITools.value).not.toContain('create_shape')

    page.disabled.value = ['find_nodes']
    page.selectTarget('ai')
    page.reset()
    expect(page.disabled.value).toEqual(usual)
    expect(disabledMCPTools.value).toEqual(['find_nodes'])
  })

  test('can leave the agent without any tool', () => {
    const page = useToolAccessSettings()
    page.disabled.value = named(configurableAITools)
    expect(enabledAIToolDefinitions(aiToolOverrides.value)).toEqual([])
    expect(disabledMCPTools.value).toEqual([])
  })
})

test.each([
  ['the packaged app', true, 'kalka-app:', false],
  ['the app in development', true, 'http:', true],
  ['the browser', false, 'https:', true]
])('tools that run scripts in %s', (_, desktop, protocol, run) => {
  const { runtimeSupportsTool, disabledForRuntime } = toolRuntime(desktop, protocol)
  expect(['eval', 'use_figma'].map(runtimeSupportsTool)).toEqual([run, run])
  expect(['render', 'write_html'].map(runtimeSupportsTool)).toEqual([true, true])
  const chosen = ['node_resize', 'eval']
  expect(disabledForRuntime(chosen)).toEqual(run ? chosen : [...chosen, 'use_figma'])
  expect(chosen).toEqual(['node_resize', 'eval'])
})
