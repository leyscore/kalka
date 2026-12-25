import { expect, test } from 'bun:test'

import { createAgentDiscovery } from '@/app/ai/agents/discovery'
import { assertAgentReady } from '@/app/ai/agents/readiness'

import { breaks, FakeComputer } from '#tests/helpers/ai/computer'

const check = (agent: 'acp' | 'pi', computer: FakeComputer | null) =>
  assertAgentReady(agent, createAgentDiscovery(computer))

test('a chat starts when Kalka’s own programs match the app', async () => {
  const computer = new FakeComputer('kalka-harness', 'kalka-mcp-http')
  await check('pi', computer)
  await check('acp', computer)
  expect(computer.looks).toBe(2)
})

test('a program of another release stops the chats that go through it', async () => {
  const computer = new FakeComputer('kalka-harness', 'kalka-mcp-http')
  computer.versions['@kalka-design/harness'] = '0.12.0'
  await check('acp', computer)
  await expect(check('pi', computer)).rejects.toMatchObject({ problem: 'companion-outdated' })
  computer.versions['@kalka-design/mcp-http'] = '0.12.0'
  await expect(check('acp', computer)).rejects.toMatchObject({ problem: 'mcp-outdated' })
})

test('only Pi needs a program to run it', async () => {
  const computer = new FakeComputer('kalka-mcp-http')
  await expect(check('pi', computer)).rejects.toMatchObject({
    name: 'AgentSetupError',
    problem: 'companion-missing'
  })
  await check('acp', computer)
  await check('acp', new FakeComputer())
})

test('a computer that cannot be looked at stops nothing', async () => {
  const computer = new FakeComputer()
  computer.beforeLook = breaks
  await check('pi', computer)
  await check('pi', null)
})
