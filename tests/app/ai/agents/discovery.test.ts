import { describe, expect, test } from 'bun:test'

import { createAgentDiscovery } from '@/app/ai/agents/discovery'
import { createDeferred } from '@/app/runtime/deferred'

import { breaks, FakeComputer } from '#tests/helpers/ai/computer'

type Discovery = ReturnType<typeof createAgentDiscovery>

const statuses = ({ agents }: Discovery) =>
  Object.fromEntries(agents.value.map(({ definition, status }) => [definition.id, status]))

describe('looking for agents', () => {
  test('tells agents that are ready from those without their adapter and those not there', async () => {
    const computer = new FakeComputer('claude', 'codex-acp')
    expect(statuses(await computer.discover())).toEqual({
      'claude-code': 'needs-adapter',
      codex: 'available',
      'gemini-cli': 'not-installed'
    })
    expect(computer.installs).toEqual([])
  })

  test('does nothing in a browser', async () => {
    const discovery = createAgentDiscovery(null)
    await discovery.refresh()
    await discovery.install('claude-code')
    expect(discovery.supported).toBe(false)
    expect(discovery.checked.value).toBe(false)
    expect(discovery.agents.value).toEqual([])
    expect(discovery.failure.value).toBeNull()
  })

  test('answers two requests with one look, and a later one with what changed', async () => {
    const computer = new FakeComputer('gemini', 'codex-acp')
    const answer = createDeferred<undefined>()
    computer.beforeLook = () => answer.promise
    const discovery = createAgentDiscovery(computer)
    const both = Promise.all([discovery.refresh(), discovery.refresh()])
    expect(discovery.scanning.value).toBe(true)
    answer.resolve(undefined)
    await both
    expect(computer.looks).toBe(1)
    expect(statuses(discovery)).toMatchObject({ 'gemini-cli': 'available', codex: 'available' })

    computer.programs.clear()
    await discovery.refresh()
    expect(Object.values(statuses(discovery))).not.toContain('available')
  })

  test('keeps what it knew when a look fails, until one works again', async () => {
    const computer = new FakeComputer('gemini')
    const discovery = await computer.discover()
    computer.beforeLook = breaks
    await discovery.refresh()
    expect(discovery.failure.value).toEqual({ step: 'lookup' })
    expect(discovery.scanning.value).toBe(false)
    expect(statuses(discovery)['gemini-cli']).toBe('available')

    computer.beforeLook = async () => undefined
    computer.programs.add('codex-acp')
    await discovery.refresh()
    expect(discovery.failure.value).toBeNull()
    expect(statuses(discovery)).toMatchObject({ 'gemini-cli': 'available', codex: 'available' })
  })
})

describe('installing the adapter of an agent', () => {
  test('waits to be asked, runs once however often it is, and looks again after', async () => {
    const computer = new FakeComputer('claude', 'npm')
    const discovery = await computer.discover()
    expect(computer.installs).toEqual([])

    const download = createDeferred<undefined>()
    const { npm } = computer
    computer.npm = (name) => download.promise.then(() => npm(name))
    const installation = discovery.install('claude-code')
    expect(discovery.installing.value).toBe('claude-code')
    await discovery.install('claude-code')
    download.resolve(undefined)
    await installation

    expect(computer.installs).toEqual([
      { name: '@agentclientprotocol/claude-agent-acp', searchPath: '/test/bin' }
    ])
    expect(statuses(discovery)['claude-code']).toBe('available')
    expect(discovery.installing.value).toBeNull()
    expect(discovery.failure.value).toBeNull()
  })

  test('says which installation failed, none of npm’s own words, and can be tried again', async () => {
    const computer = new FakeComputer('codex', 'npm')
    const { npm } = computer
    computer.npm = breaks
    const discovery = await computer.discover()
    await discovery.install('codex')
    expect(discovery.failure.value).toEqual({ step: 'install', target: 'codex' })
    expect(discovery.installing.value).toBeNull()
    expect(statuses(discovery).codex).toBe('needs-adapter')

    computer.npm = npm
    await discovery.install('codex')
    expect(discovery.failure.value).toBeNull()
    expect(statuses(discovery).codex).toBe('available')
  })

  test('needs npm, which an agent that is ready does without', async () => {
    const computer = new FakeComputer('claude', 'gemini')
    const discovery = await computer.discover()
    expect(statuses(discovery)['gemini-cli']).toBe('available')
    await discovery.install('gemini-cli')
    expect(discovery.failure.value).toBeNull()
    await discovery.install('claude-code')
    expect(discovery.failure.value).toEqual({ step: 'npm' })
    expect(computer.installs).toEqual([])
  })
})

describe('installing the MCP server', () => {
  test('installs it once, finds it, and starts it', async () => {
    const computer = new FakeComputer('gemini', 'npm')
    const discovery = await computer.discover()
    const download = createDeferred<undefined>()
    const { npm } = computer
    computer.npm = (name) => download.promise.then(() => npm(name))
    const setup = discovery.install('mcp')
    await discovery.install('mcp')
    expect(computer.starts).toBe(0)
    download.resolve(undefined)
    await setup
    expect(computer.installs).toHaveLength(1)
    expect(computer.starts).toBe(1)
    expect(discovery.mcp.value).toMatchObject({ installed: true, outdated: false, bundled: false })
    expect(discovery.failure.value).toBeNull()
  })

  test('starts one that is installed again, without npm', async () => {
    const computer = new FakeComputer('gemini', 'kalka-mcp-http')
    computer.beforeStart = breaks
    const discovery = await computer.discover()
    await discovery.install('mcp')
    expect(discovery.failure.value).toEqual({ step: 'start', target: 'mcp' })
    computer.beforeStart = async () => undefined
    await discovery.install('mcp')
    expect(discovery.failure.value).toBeNull()
    expect(computer.starts).toBe(2)
    expect(computer.installs).toEqual([])
  })

  test('reports an update that leaves the old one first on the path', async () => {
    const computer = new FakeComputer('npm', 'kalka-mcp-http')
    computer.paths['kalka-mcp-http'] = '/home/me/.bun/bin/mcp'
    computer.versions['@kalka-design/mcp-http'] = '0.12.0'
    const discovery = await computer.discover()
    expect(discovery.mcp.value.outdated).toBe(true)
    expect(discovery.mcp.value.command).toStartWith('bun add -g @kalka-design/mcp-http@')
    await discovery.install('mcp')
    expect(computer.installs).toHaveLength(1)
    expect(computer.starts).toBe(0)
    expect(discovery.failure.value).toEqual({ step: 'install', target: 'mcp' })
  })

  test('counts the one built into the app as installed and current', async () => {
    const computer = new FakeComputer('gemini')
    computer.bundledMCP = true
    const { mcp } = await computer.discover()
    expect(mcp.value).toMatchObject({ bundled: true, installed: true, outdated: false })
  })
})

describe('installing the program that runs Pi', () => {
  test('puts it there, and replaces one of another release', async () => {
    const computer = new FakeComputer('npm')
    const discovery = await computer.discover()
    expect(discovery.harness.value.installed).toBe(false)
    await discovery.install('harness')
    expect(discovery.harness.value).toMatchObject({ installed: true, outdated: false })

    computer.versions['@kalka-design/harness'] = '0.12.0'
    await discovery.refresh()
    expect(discovery.harness.value.outdated).toBe(true)
    computer.npm = async () => {
      computer.versions['@kalka-design/harness'] = '0.0.1'
    }
    await discovery.install('harness')
    expect(discovery.harness.value.outdated).toBe(false)
    expect(discovery.failure.value).toBeNull()

    // Now that it matches, there is nothing more to install.
    await discovery.install('harness')
    expect(computer.installs.map(({ name }) => name)).toEqual([
      '@kalka-design/harness',
      '@kalka-design/harness'
    ])
    expect(computer.starts).toBe(0)
  })

  test('needs npm, and says when npm failed', async () => {
    const withoutNpm = await new FakeComputer().discover()
    await withoutNpm.install('harness')
    expect(withoutNpm.failure.value).toEqual({ step: 'npm' })

    const computer = new FakeComputer('npm')
    computer.npm = breaks
    const discovery = await computer.discover()
    await discovery.install('harness')
    expect(discovery.failure.value).toEqual({ step: 'install', target: 'harness' })
  })
})
