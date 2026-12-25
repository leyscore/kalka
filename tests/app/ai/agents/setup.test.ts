import { describe, expect, test } from 'bun:test'

import { delay } from 'es-toolkit'
import { ref } from 'vue'

import { ACP_AGENTS, type ACPAgentID } from '@kalka/core/constants'

import { createAgentDiscovery } from '@/app/ai/agents/discovery'
import { agentSetupView, piSetupView, useAgentSetup, usePiSetup } from '@/app/ai/agents/setup'

import { breaks, FakeComputer } from '#tests/helpers/ai/computer'
import { expectDefined } from '#tests/helpers/assert'

const BY_HAND = {
  harness: expect.stringMatching(/^npm i -g @kalka-design\/harness@/),
  mcp: expect.stringMatching(/^npm i -g @kalka-design\/mcp-http@/)
}
const PI = {
  agentDir: '/home/test/.pi/agent',
  defaultModel: 'openai-codex/gpt-5.6',
  signedIn: true
}

function definition(id: ACPAgentID) {
  return expectDefined(
    ACP_AGENTS.find((agent) => agent.id === id),
    id
  )
}

/** Guided setup on a computer, looked at once, with what it shows for an agent and for Pi. */
async function setupOn(computer: FakeComputer | null) {
  const setup = useAgentSetup(createAgentDiscovery(computer), async () => PI)
  await setup.refreshAgents()
  return {
    ...setup,
    agent: (id: ACPAgentID) => agentSetupView(definition(id), setup.agentSetup(`acp:${id}`)),
    pi: () => piSetupView(expectDefined(setup.piSetup('harness:pi'), 'Pi'))
  }
}

describe('setting up a coding agent', () => {
  test('offers its adapter and an MCP server of another release in one click', async () => {
    const computer = new FakeComputer('claude', 'npm', 'kalka-mcp-http')
    computer.versions['@kalka-design/mcp-http'] = '0.12.0'
    const setup = await setupOn(computer)
    expect(setup.agent('claude-code')).toEqual({
      mcp: { state: 'outdated', installing: false, fixable: true },
      problem: null,
      canInstallAdapter: true,
      installingAdapter: false,
      busy: false,
      commands: { agent: undefined, mcp: undefined }
    })

    computer.versions['@kalka-design/mcp-http'] = '0.0.0'
    await setup.installAgent('acp:claude-code')
    expect(setup.agent('claude-code')).toMatchObject({
      mcp: { state: 'ready', fixable: false },
      canInstallAdapter: false
    })
  })

  test('leaves it all to do by hand without npm', async () => {
    const setup = await setupOn(new FakeComputer('claude'))
    expect(setup.agent('claude-code')).toMatchObject({
      mcp: { state: 'missing', fixable: false },
      problem: 'needs-npm',
      canInstallAdapter: false,
      commands: { agent: definition('claude-code').installCommand, mcp: BY_HAND.mcp }
    })
  })

  test('names the command of an agent that has no adapter to install', async () => {
    const setup = await setupOn(new FakeComputer('npm'))
    expect(setup.agent('gemini-cli').commands.agent).toBe(definition('gemini-cli').installCommand)
  })

  test('shows the command of what failed to install', async () => {
    const computer = new FakeComputer('claude', 'npm')
    computer.npm = breaks
    const setup = await setupOn(computer)
    await setup.installMCP()
    expect(setup.agent('claude-code')).toMatchObject({
      problem: 'install-failed',
      commands: { agent: undefined, mcp: BY_HAND.mcp }
    })
    await setup.installAgent('acp:claude-code')
    expect(setup.agent('claude-code').commands).toEqual({
      agent: definition('claude-code').installCommand,
      mcp: undefined
    })
  })

  test('is busy, and says with what, while something is being installed', async () => {
    const computer = new FakeComputer('claude', 'npm')
    const setup = await setupOn(computer)
    const adapter = setup.installAgent('acp:claude-code')
    expect(setup.agent('claude-code')).toMatchObject({ installingAdapter: true, busy: true })
    expect(setup.pi().busy).toBe(false)
    await adapter
    const mcp = setup.installMCP()
    expect(setup.agent('claude-code')).toMatchObject({
      mcp: { installing: true },
      installingAdapter: false,
      busy: true
    })
    expect(setup.pi().busy).toBe(true)
    await mcp
    expect(setup.agent('claude-code').busy).toBe(false)
  })

  test('only gives instructions in a browser', async () => {
    const setup = await setupOn(null)
    expect(setup.agent('claude-code')).toMatchObject({
      commands: { agent: definition('claude-code').installCommand, mcp: BY_HAND.mcp }
    })
  })
})

describe('setting up Pi', () => {
  test('installs the program that runs it, and reads the model chosen in Pi', async () => {
    const computer = new FakeComputer('npm', 'kalka-mcp-http')
    const setup = await setupOn(computer)
    expect(setup.piSetup('harness:pi')?.defaultModel).toBe(PI.defaultModel)
    expect(setup.piSetup('acp:codex')).toBeUndefined()
    expect(setup.pi().harness).toMatchObject({ state: 'missing', fixable: true })

    await setup.installAgent('harness:pi')
    expect(computer.installs.map(({ name }) => name)).toEqual(['@kalka-design/harness'])
    const ready = { state: 'ready', installing: false, fixable: false } as const
    expect(setup.pi()).toEqual({
      harness: ready,
      mcp: ready,
      problem: null,
      busy: false,
      commands: []
    })
  })

  test('asks for npm once the computer was looked at, with the commands to run instead', async () => {
    const setup = await setupOn(new FakeComputer('kalka-mcp-http'))
    expect(setup.pi()).toMatchObject({ problem: 'needs-npm', commands: [BY_HAND.harness] })
    const unchecked = useAgentSetup(createAgentDiscovery(new FakeComputer()))
    const state = expectDefined(unchecked.piSetup('harness:pi'), 'Pi')
    expect(piSetupView(state).problem).toBeNull()
  })

  test('its failed installation is no concern of an agent, nor the other way round', async () => {
    const computer = new FakeComputer('codex', 'npm', 'kalka-mcp-http')
    computer.npm = breaks
    const setup = await setupOn(computer)
    await setup.installAgent('harness:pi')
    expect(setup.pi()).toMatchObject({ problem: 'install-failed', commands: [BY_HAND.harness] })
    expect(setup.agent('codex').problem).toBeNull()

    await setup.installAgent('acp:codex')
    expect(setup.agent('codex').problem).toBe('install-failed')
    expect(setup.pi()).toMatchObject({ problem: null, commands: [] })
  })
})

describe('Pi in the model settings', () => {
  const settings = (computer: FakeComputer | null, active: ReturnType<typeof ref<boolean>>) =>
    usePiSetup(
      () => active.value === true,
      useAgentSetup(createAgentDiscovery(computer), async () => null)
    )

  test('is checked each time the editor comes to it', async () => {
    const computer = new FakeComputer('npm', 'kalka-harness')
    const active = ref<boolean>(false)
    const { state } = settings(computer, active)
    expect(state.value).toBeUndefined()
    expect(computer.looks).toBe(0)

    for (const visit of [1, 2]) {
      active.value = true
      await delay(0)
      expect(computer.looks).toBe(visit)
      expect(state.value?.harness.installed).toBe(true)
      active.value = false
      await delay(0)
      expect(state.value).toBeUndefined()
    }
  })

  test('has nothing to check in a browser', () => {
    expect(settings(null, ref<boolean>(true)).state.value).toBeUndefined()
  })
})
