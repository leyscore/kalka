import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { ref, type Ref } from 'vue'

import { ALL_TOOLS, isToolExposed, type ToolDef } from '@kalka/core/tools'

import { getWebMCPTools, resolveWebMCPMode, type WebMCPMode } from '@/app/automation/webmcp/policy'
import { createWebMCPRuntimeService } from '@/app/automation/webmcp/service'

import { expectDefined } from '#tests/helpers/assert'
import { FakeModelContext } from '#tests/helpers/webmcp'

describe('what a page offers its browser', () => {
  const namesFor = (mode: WebMCPMode, tools: ToolDef[]) =>
    getWebMCPTools(mode, tools).map(({ name }) => name)

  test('follows the setting, within what a tool allows and how it runs', () => {
    const template = expectDefined(ALL_TOOLS[0], 'a tool to copy')
    const tool = (
      name: string,
      mutation: ToolDef['execution']['mutation'],
      { kind = 'sync', webmcp }: { kind?: 'sync' | 'async'; webmcp?: boolean } = {}
    ) =>
      ({
        ...template,
        name,
        mutates: mutation !== 'none',
        execution: { kind, mutation },
        exposure: webmcp === undefined ? {} : { webmcp }
      }) as ToolDef
    const tools = [
      tool('read', 'none'),
      tool('edit', 'properties'),
      tool('kept from pages', 'none', { webmcp: false }),
      tool('restructures', 'document', { webmcp: true }),
      tool('takes a while', 'document', { kind: 'async' })
    ]
    expect(namesFor('off', tools)).toEqual([])
    expect(namesFor('inspect', tools)).toEqual(['read'])
    expect(namesFor('edit', tools)).toEqual(['read', 'edit'])
  })

  test('is nothing, only tools that read, or those that edit as well', () => {
    expect(getWebMCPTools('off')).toEqual([])
    const [inspect, edit] = [getWebMCPTools('inspect'), getWebMCPTools('edit')]
    expect(inspect.length).toBeGreaterThan(0)
    expect(inspect.filter(({ mutates }) => mutates)).toEqual([])
    expect(edit.some(({ mutates }) => mutates)).toBe(true)
    expect(edit.filter((tool) => !isToolExposed(tool, 'webmcp'))).toEqual([])
  })

  test('is nothing when the stored setting makes no sense', () => {
    expect((['off', 'inspect', 'edit'] as const).map(resolveWebMCPMode)).toEqual([
      'off',
      'inspect',
      'edit'
    ])
    const nonsense = [undefined, null, true, {}, 'all', 'EDIT']
    expect(new Set(nonsense.map(resolveWebMCPMode))).toEqual(new Set(['off']))
  })
})

describe('the service that keeps the browser up to date', () => {
  let service: ReturnType<typeof createWebMCPRuntimeService>
  let browser: FakeModelContext
  let mode: Ref<WebMCPMode>
  let ran = 0

  beforeEach(() => {
    service = createWebMCPRuntimeService()
    browser = new FakeModelContext()
    mode = ref('off')
    ran = 0
  })
  afterEach(() => service.stop())

  const start = (context: FakeModelContext | undefined = browser) =>
    service.start(context, mode, () => ({ execute: async () => ++ran }))

  /** Lets the registrations under way finish; they take only microtasks. */
  async function settled() {
    for (let turn = 0; turn < 1000 && service.state.status === 'starting'; turn++) {
      await Promise.resolve()
    }
    return service.state
  }

  test('takes tools away at once, from an agent that still holds one too', async () => {
    start()
    expect(service.state.status).toBe('off')
    expect(browser.tools.size).toBe(0)

    mode.value = 'edit'
    expect((await settled()).status).toBe('ready')
    const held = browser.caller('set_fill')

    mode.value = 'inspect'
    await expect(held({ id: 'node', color: '#ffffff' })).rejects.toThrow()
    expect(ran).toBe(0)
    const { status, toolCount } = await settled()
    expect([status, toolCount]).toEqual(['ready', getWebMCPTools('inspect').length])
    expect(browser.tools.size).toBe(toolCount)
    expect(browser.tools.has('set_fill')).toBe(false)

    mode.value = 'off'
    expect(browser.tools.size).toBe(0)
    expect(service.state.status).toBe('off')
  })

  test('ends at the last of several quick changes, and follows none once stopped', async () => {
    mode.value = 'edit'
    const stop = start()
    await Promise.resolve()
    for (const next of ['inspect', 'off', 'edit'] as const) mode.value = next
    expect((await settled()).status).toBe('ready')
    expect(browser.tools.size).toBe(getWebMCPTools('edit').length)

    stop()
    mode.value = 'inspect'
    await Promise.resolve()
    expect(browser.tools.size).toBe(0)
    expect(service.state.status).toBe('off')
  })

  test('says why there are no tools', async () => {
    mode.value = 'inspect'
    service.start(undefined, mode, () => ({ execute: async () => null }))
    expect(service.state.status).toBe('unsupported')

    start(new FakeModelContext(0))
    expect(await settled()).toMatchObject({
      status: 'error',
      toolCount: 0,
      error: 'Permission denied'
    })
  })
})
