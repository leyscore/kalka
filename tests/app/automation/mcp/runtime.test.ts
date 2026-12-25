import { describe, expect, test } from 'bun:test'

import type { ToolDescriptor } from '@kalka/mcp/tools'

import type { MCPFailure } from '@/app/automation/mcp/failure'
import { createMCPRuntimeService } from '@/app/automation/mcp/runtime'
import type { AutomationServerHandle } from '@/app/automation/mcp/spawn'
import type { EditorStore } from '@/app/editor/session/create'

import { asDouble } from '#tests/helpers/doubles'

const editor = () => asDouble<EditorStore>({})
const OK = { ok: true } as const

const TOOL: ToolDescriptor = {
  name: 'read_page',
  description: 'Reads the page',
  effect: 'read',
  availability: 'default',
  capabilities: ['document:read'],
  enabled: true
}

/** Lets the steps under way go on until they wait for something else. */
const settle = () => Bun.sleep(0)

/**
 * A computer on which one server can run, and the app that looks after it. A test changes the
 * computer: a server that is there already belongs to another app.
 */
function computer(at: { running?: boolean; startsNothing?: boolean } = {}) {
  const world = {
    running: false,
    startsNothing: false,
    /** Whether the server refuses to end. */
    sticks: false,
    startFailure: null as MCPFailure | null,
    healthFailure: null as MCPFailure | null,
    /** What a health check waits for. */
    healthWaits: Promise.resolve() as Promise<unknown>,
    ...at
  }
  /** What was done, in order. */
  const log: string[] = []
  /** The tools shown in Settings, after each change. */
  const shown: string[][] = []
  /** How often the app looked whether the server of another app is there. */
  let looks = 0
  let look: (() => void) | null = null

  async function spawn(): Promise<AutomationServerHandle | null> {
    log.push('find or start')
    if (world.startsNothing) return null
    const managed = !world.running
    world.running = true
    const isThere = async () => {
      looks++
      return world.running
    }
    return {
      authToken: 'secret',
      managed,
      disconnect() {
        if (!managed) return
        if (world.sticks) throw new Error('It will not end')
        world.running = false
        log.push('end')
      },
      ...(managed ? {} : { isThere })
    }
  }

  const service = createMCPRuntimeService({
    spawn,
    async readHealth(_token, includeTools) {
      await world.healthWaits
      if (!world.running || world.healthFailure) return null
      return { status: 'ok', version: '1.2.3', tools: includeTools ? [TOOL] : undefined }
    },
    getStartupFailure: () => world.startFailure,
    getHealthFailure: () => world.healthFailure,
    setToolDescriptors: (tools) => void shown.push(tools.map(({ name }) => name)),
    canConnect: () => true,
    connect() {
      log.push('connect')
      return () => void log.push('let go')
    },
    repeat(task) {
      look = task
      return () => (look = null)
    }
  })
  return {
    world,
    log,
    shown,
    service,
    state: service.state,
    looks: () => looks,
    watches: () => look !== null,
    /** Lets the time pass after which the app looks at the server of another app. */
    async later() {
      look?.()
      await settle()
    }
  }
}

describe('a server that starts', () => {
  test('is running once it answers, and only then is the page on it', async () => {
    const { service, state, log, world } = computer()
    const answer = Promise.withResolvers<unknown>()
    world.healthWaits = answer.promise
    const started = service.start(editor)
    await settle()
    expect([state.status, log]).toEqual(['starting', ['find or start']])
    answer.resolve(null)
    expect(await started).toEqual(OK)
    expect(state).toMatchObject({ status: 'running', version: '1.2.3', failure: null })
    expect(log).toEqual(['find or start', 'connect'])
  })

  test('lists its tools only from when Settings asks for them', async () => {
    const { service, shown } = computer()
    await service.start(editor)
    expect(shown.at(-1)).toEqual([])
    await service.refresh()
    expect(shown.at(-1)).toEqual([TOOL.name])
    await service.restart()
    expect(shown.at(-1)).toEqual([TOOL.name])
  })
})

describe('a server that does not start says why', () => {
  test('when nothing could be started', async () => {
    const { service, state, world } = computer({ startsNothing: true })
    world.startFailure = { code: 'not-installed', detail: '@kalka-design/mcp-http' }
    expect((await service.start(editor)).ok).toBe(false)
    expect(state).toMatchObject({ status: 'error', failure: world.startFailure })
  })

  test.each(['rejected', 'malformed'] as const)(
    'when what answers in its place is %s',
    async (code) => {
      const { service, state, world, log } = computer()
      world.healthFailure = { code, detail: 'What it said' }
      expect((await service.start(editor)).ok).toBe(false)
      expect(state).toMatchObject({ status: 'error', failure: world.healthFailure })
      expect(log).toEqual(['find or start', 'end'])
    }
  )

  test('when it never answers, and is not left behind', async () => {
    const { service, state, world, log } = computer()
    world.healthFailure = { code: 'unreachable', detail: 'Refused' }
    expect((await service.start(editor)).ok).toBe(false)
    expect(state.failure).toEqual({ code: 'unreachable', detail: state.endpoint })
    expect(log).toEqual(['find or start', 'end'])
  })
})

describe('a server that is stopped', () => {
  test('is not shown running by a check that began before', async () => {
    const { service, state, world } = computer()
    await service.start(editor)
    const answer = Promise.withResolvers<unknown>()
    world.healthWaits = answer.promise
    const both = [service.refresh(), service.stop()]
    answer.resolve(null)
    expect(await Promise.all(both)).toEqual([OK, OK])
    expect(state.status).toBe('stopped')
  })

  test('starts again for the same editor', async () => {
    const { service, state, log } = computer()
    await service.start(editor)
    log.length = 0
    expect(await service.restart()).toEqual(OK)
    expect(state.status).toBe('running')
    expect(log).toEqual(['let go', 'end', 'find or start', 'connect'])
  })

  test.each(['stop', 'restart'] as const)(
    'is given up if it will not end, and no other is started by %s',
    async (action) => {
      const { service, state, world, log, shown } = computer()
      await service.start(editor)
      world.sticks = true
      expect((await service[action]()).ok).toBe(false)
      expect(state).toMatchObject({ status: 'error', version: null })
      expect(shown.at(-1)).toEqual([])
      expect(log).toEqual(['find or start', 'connect', 'let go'])
    }
  )
})

describe('a server that is planned for later', () => {
  /** A server planned for when the app is idle. */
  function planned() {
    const setting = computer()
    const plan = { isOn: true, begin: (): void => undefined }
    setting.service.schedule(editor, (task) => {
      plan.begin = task
      return () => (plan.isOn = false)
    })
    return { ...setting, plan }
  }

  test('starts once the app is idle', async () => {
    const { service, state, log, plan } = planned()
    await settle()
    expect([state.status, log]).toEqual(['idle', []])
    plan.begin()
    expect(await service.ensure()).toEqual(OK)
    expect([state.status, log]).toEqual(['running', ['find or start', 'connect']])
  })

  test('starts sooner, and once, for those that need it', async () => {
    const { service, log, plan } = planned()
    expect(await Promise.all([service.ensure(), service.ensure()])).toEqual([OK, OK])
    expect(plan.isOn).toBe(false)
    plan.begin()
    await settle()
    expect(log).toEqual(['find or start', 'connect'])
  })

  test('cannot be needed before there is an editor', async () => {
    const { service, state, log } = computer()
    expect((await service.ensure()).ok).toBe(false)
    expect([state.status, log]).toEqual(['idle', []])
  })
})

describe('of many windows, the one in front', () => {
  test('is alone on the server', async () => {
    const { service, state, log } = computer()
    await service.setBridgeTarget(false)
    await service.start(editor)
    expect(log).toEqual(['find or start'])
    await service.setBridgeTarget(true)
    await service.setBridgeTarget(false)
    expect(log).toEqual(['find or start', 'connect', 'let go'])
    expect(state.status).toBe('running')
  })

  test('finds the server of another window again when it comes forward', async () => {
    const { service, state, log } = computer({ running: true })
    await service.setBridgeTarget(false)
    await service.start(editor)
    await service.setBridgeTarget(true)
    expect(log).toEqual(['find or start', 'find or start', 'connect'])
    expect(state.status).toBe('running')
  })

  test('starts its own server again if that is gone when it comes forward', async () => {
    const { service, state, world, log } = computer()
    await service.start(editor)
    world.running = false
    log.length = 0
    await service.setBridgeTarget(true)
    expect(log).toEqual(['let go', 'end', 'find or start', 'connect'])
    expect(state.status).toBe('running')
  })
})

describe('the server of another app', () => {
  async function joined() {
    const setting = computer({ running: true })
    await setting.service.start(editor)
    return setting
  }

  test('is replaced once it is gone, by one that needs no watching', async () => {
    const { state, world, later, log, watches } = await joined()
    await later()
    expect(state).toMatchObject({ status: 'running', externallyManaged: true })

    world.running = false
    await later()
    expect(state).toMatchObject({ status: 'running', externallyManaged: false })
    expect(log.slice(-2)).toEqual(['find or start', 'connect'])
    expect(watches()).toBe(false)
  })

  test('is left to the window in front once it is gone', async () => {
    const { service, state, world, later, looks } = await joined()
    await service.setBridgeTarget(false)
    world.running = false
    await later()
    expect(looks()).toBe(0)
    await service.setBridgeTarget(true)
    expect(state).toMatchObject({ status: 'running', externallyManaged: false })
  })

  test('leaves its place to one that the person starts', async () => {
    const { service, state, world, watches } = await joined()
    world.running = false
    await service.refresh()
    expect(state).toMatchObject({ status: 'stopped', externallyManaged: false })
    await service.restart()
    expect(state.status).toBe('running')
    await service.stop()
    expect(watches()).toBe(false)
  })
})
