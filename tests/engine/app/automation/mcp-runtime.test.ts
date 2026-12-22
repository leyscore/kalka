import { describe, expect, test } from 'bun:test'

import type { ToolDescriptor } from '@kalka/mcp/tools'

import { createMCPRuntimeService, type MCPRuntimeDependencies } from '@/app/automation/mcp/runtime'

function descriptor(name = 'get_page_tree'): ToolDescriptor {
  return {
    name,
    description: name,
    effect: 'read',
    availability: 'default',
    capabilities: ['document:read'],
    enabled: true
  }
}

function setup(overrides: Partial<MCPRuntimeDependencies> = {}) {
  const calls: string[] = []
  const catalogs: ToolDescriptor[][] = []
  const dependencies: MCPRuntimeDependencies = {
    canConnect: () => true,
    repeat: () => () => undefined,
    connect: () => {
      calls.push('connect')
      return () => calls.push('disconnect-bridge')
    },
    readHealth: async () => ({ status: 'ok', version: '0.14.0', tools: [descriptor()] }),
    setToolDescriptors: (tools) => catalogs.push(tools),
    getStartupFailure: () => null,
    getHealthFailure: () => null,
    spawn: async () => ({
      authToken: 'token',
      managed: true,
      disconnect: () => {
        calls.push('disconnect-server')
      }
    }),
    ...overrides
  }
  return { calls, catalogs, service: createMCPRuntimeService(dependencies) }
}

const getStore = () => ({}) as never

describe('MCP runtime service', () => {
  test('asks for tools only when Settings needs them and refreshes them after a restart', async () => {
    const { service, catalogs } = setup({
      readHealth: async (_token, includeTools) => ({
        status: 'ok',
        tools: includeTools ? [descriptor()] : undefined
      })
    })
    await service.start(getStore)
    expect(catalogs.at(-1)).toEqual([])
    await service.refresh()
    expect(catalogs.at(-1)).toEqual([descriptor()])
    await service.restart()
    expect(catalogs.at(-1)).toEqual([descriptor()])
    await service.stop()
  })

  test('starts only after a healthy server response', async () => {
    const { calls, catalogs, service } = setup()

    expect(await service.start(getStore)).toEqual({ ok: true })
    expect(service.state.status).toBe('running')
    expect(service.state.version).toBe('0.14.0')
    expect(calls).toEqual(['connect'])
    expect(catalogs.at(-1)?.map((tool) => tool.name)).toEqual(['get_page_tree'])
  })

  test('serializes refresh behind stop so stale health cannot restore running state', async () => {
    let releaseHealth: (() => void) | undefined
    const blockedHealth = new Promise<void>((resolve) => {
      releaseHealth = resolve
    })
    let healthCalls = 0
    const { service } = setup({
      readHealth: async () => {
        healthCalls++
        if (healthCalls === 2) await blockedHealth
        return { status: 'ok', tools: [descriptor()] }
      }
    })
    await service.start(getStore)

    const refresh = service.refresh()
    const stop = service.stop()
    releaseHealth?.()
    await Promise.all([refresh, stop])

    expect(service.state.status).toBe('stopped')
  })

  test('reports startup failure and cleans up the spawned server', async () => {
    const { calls, service } = setup({ readHealth: async () => null })

    const result = await service.start(getStore)

    expect(result.ok).toBe(false)
    expect(service.state.status).toBe('error')
    expect(service.state.failure).toEqual({ code: 'unreachable', detail: expect.any(String) })
    expect(calls).toEqual(['disconnect-server'])
  })

  test('surfaces why the server could not start instead of a generic message', async () => {
    const { service } = setup({
      spawn: async () => null,
      readHealth: async () => null,
      getStartupFailure: () => ({ code: 'not-installed', detail: '@kalka/mcp@0.15.0' })
    })

    await service.start(getStore)

    expect(service.state.failure).toEqual({
      code: 'not-installed',
      detail: '@kalka/mcp@0.15.0'
    })
  })

  test('distinguishes a rejected token from a missing server', async () => {
    const { service } = setup({
      readHealth: async () => null,
      getHealthFailure: () => ({ code: 'rejected', detail: 'HTTP 401' })
    })

    await service.start(getStore)

    expect(service.state.failure).toEqual({ code: 'rejected', detail: 'HTTP 401' })
  })

  test('reports an unexpected health payload', async () => {
    const { service } = setup({
      readHealth: async () => null,
      getHealthFailure: () => ({ code: 'malformed', detail: 'HTTP 200' })
    })

    await service.start(getStore)

    expect(service.state.failure).toEqual({ code: 'malformed', detail: 'HTTP 200' })
  })

  test('clears local runtime state even when server shutdown fails', async () => {
    const { catalogs, service } = setup({
      spawn: async () => ({
        authToken: 'token',
        managed: true,
        disconnect: () => {
          throw new Error('shutdown failed')
        }
      })
    })
    await service.start(getStore)

    const result = await service.stop()

    expect(result.ok).toBe(false)
    expect(service.state.status).toBe('error')
    expect(service.state.version).toBeNull()
    expect(catalogs.at(-1)).toEqual([])
  })

  test('does not start a replacement when shutdown fails', async () => {
    let spawnCalls = 0
    const { service } = setup({
      spawn: async () => {
        spawnCalls++
        return {
          authToken: 'token',
          managed: true,
          disconnect: () => {
            throw new Error('shutdown failed')
          }
        }
      }
    })
    await service.start(getStore)

    const result = await service.restart()

    expect(result.ok).toBe(false)
    expect(spawnCalls).toBe(1)
    expect(service.state.status).toBe('error')
  })

  test('restarts with the retained editor store inside one lifecycle operation', async () => {
    const { calls, service } = setup()
    await service.start(getStore)

    expect(await service.restart()).toEqual({ ok: true })
    expect(service.state.status).toBe('running')
    expect(calls).toEqual(['connect', 'disconnect-bridge', 'disconnect-server', 'connect'])
  })

  test('a scheduled server starts only when its deferred task runs', async () => {
    let spawnCalls = 0
    const deferred: { run?: () => void } = {}
    const { service } = setup({
      spawn: async () => {
        spawnCalls++
        return { authToken: null, managed: true, disconnect: () => undefined }
      }
    })

    service.schedule(getStore, (run) => {
      deferred.run = run
      return () => undefined
    })
    expect(spawnCalls).toBe(0)
    expect(service.state.status).toBe('idle')

    deferred.run?.()
    expect(await service.ensure()).toEqual({ ok: true })
    expect(spawnCalls).toBe(1)
    expect(service.state.status).toBe('running')
  })

  test('ensure starts a scheduled server at once and cancels the deferred start', async () => {
    let spawnCalls = 0
    let cancelled = false
    const deferred: { run?: () => void } = {}
    const { service } = setup({
      spawn: async () => {
        spawnCalls++
        return { authToken: null, managed: true, disconnect: () => undefined }
      }
    })
    service.schedule(getStore, (run) => {
      deferred.run = run
      return () => {
        cancelled = true
      }
    })

    const [first, second] = await Promise.all([service.ensure(), service.ensure()])
    deferred.run?.()

    expect(first).toEqual({ ok: true })
    expect(second).toEqual({ ok: true })
    expect(cancelled).toBe(true)
    expect(spawnCalls).toBe(1)
  })

  test('ensure without an editor reports that it cannot start', async () => {
    const { service } = setup()

    const result = await service.ensure()

    expect(result.ok).toBe(false)
    expect(service.state.status).toBe('idle')
  })

  test('only the editor window in front holds the app connection', async () => {
    const { calls, service } = setup()
    await service.setBridgeTarget(false)
    await service.start(getStore)
    expect(calls).toEqual([])

    await service.setBridgeTarget(true)
    expect(calls).toEqual(['connect'])
    await service.setBridgeTarget(false)
    expect(calls).toEqual(['connect', 'disconnect-bridge'])
    expect(service.state.status).toBe('running')
  })

  test('a window that comes forward finds the server again when another window owns it', async () => {
    let spawns = 0
    const { calls, service } = setup({
      spawn: async () => {
        spawns++
        return { authToken: `token-${spawns}`, managed: false, disconnect: () => undefined }
      }
    })
    await service.setBridgeTarget(false)
    await service.start(getStore)

    await service.setBridgeTarget(true)
    expect(spawns).toBe(2)
    expect(calls).toEqual(['connect'])
    expect(service.state.status).toBe('running')
  })

  /** A server another app runs, and how this one looks after it, `look` being one look at it. */
  function setupBesideAnotherApp() {
    const other = { runs: true, looks: 0 }
    const isThere = async () => {
      other.looks++
      return other.runs
    }
    const watch: { look?: () => void } = {}
    const setting = setup({
      readHealth: async () => (other.runs ? { status: 'ok' } : null),
      spawn: async () => {
        const joined = other.runs && { isThere }
        other.runs = true
        return { authToken: 'token', managed: !joined, disconnect: () => undefined, ...joined }
      },
      repeat: (task) => {
        watch.look = task
        return () => delete watch.look
      }
    })
    return { ...setting, other, watch }
  }

  test('starts its own server once the one of another app is gone', async () => {
    const { calls, service, other, watch } = setupBesideAnotherApp()
    await service.start(getStore)
    expect(service.state).toMatchObject({ status: 'running', externallyManaged: true })

    watch.look?.()
    await service.setBridgeTarget(true)
    expect(service.state.externallyManaged).toBe(true)

    other.runs = false
    watch.look?.()
    await service.ensure()
    await Bun.sleep(0)
    expect(service.state).toMatchObject({ status: 'running', externallyManaged: false })
    expect(calls.at(-1)).toBe('connect')
    // Its own server ends with it, so there is nothing left to watch.
    expect(watch.look).toBeUndefined()
  })

  test('a window at the back leaves a lost server to the one in front', async () => {
    const { service, other, watch } = setupBesideAnotherApp()
    await service.start(getStore)
    await service.setBridgeTarget(false)
    other.runs = false
    const { looks } = other

    watch.look?.()
    await Bun.sleep(0)
    expect(other.looks).toBe(looks)

    await service.setBridgeTarget(true)
    expect(service.state).toMatchObject({ status: 'running', externallyManaged: false })
  })

  test('people may start a server where the one of another app was', async () => {
    const { service, other, watch } = setupBesideAnotherApp()
    await service.start(getStore)
    other.runs = false

    await service.refresh()
    expect(service.state).toMatchObject({ status: 'stopped', externallyManaged: false })

    await service.restart()
    expect(service.state.status).toBe('running')
    await service.stop()
    expect(watch.look).toBeUndefined()
  })

  test('starts the server again when the one it started is gone', async () => {
    let healthy = true
    let spawns = 0
    const { calls, service } = setup({
      readHealth: async () => (healthy ? { status: 'ok', tools: [descriptor()] } : null),
      spawn: async () => {
        spawns++
        healthy = true
        return {
          authToken: 'token',
          managed: true,
          disconnect: () => {
            calls.push('kill')
          }
        }
      }
    })
    await service.start(getStore)
    healthy = false

    await service.setBridgeTarget(true)
    expect(spawns).toBe(2)
    expect(calls).toEqual(['connect', 'disconnect-bridge', 'kill', 'connect'])
    expect(service.state.status).toBe('running')
  })
})
