import { expect, describe, test } from 'bun:test'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { McpServer } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { APP_NOT_RUNNING_MESSAGE } from '../../src/app-status'
import { registerTools } from '../../src/server'
import { stdioToolPolicy } from '../../src/stdio/policy'
import { removeDiscoveryFile } from '../../src/transport/discovery'
import { testSocketPath } from '../helpers/http'
import { runServer } from '../helpers/running-server'
import { startStdioClient } from '../helpers/stdio-client'

test('a stdio bridge started before Kalka lists its tools, and works once the app is up', async () => {
  await removeDiscoveryFile()
  const socketPath = testSocketPath()
  await using client = await startStdioClient({ socketPath })
  const offered = await client.toolNames()
  expect(offered).toContain('get_selection')
  expect(offered).toContain('rename_node')

  // An answer to pass on to the user, rather than a call that hangs until the client gives up.
  const askedAt = Date.now()
  const closed = await client.call('get_selection')
  expect(closed.failed).toBe(true)
  expect(v.parse(v.pipe(v.string(), v.parseJson()), closed.text)).toEqual({
    error: APP_NOT_RUNNING_MESSAGE
  })
  expect(APP_NOT_RUNNING_MESSAGE).toContain('Ask the user to open the Kalka desktop app')
  expect(Date.now() - askedAt).toBeLessThan(5_000)

  // The very next call finds the app, with no timer to wait for; then the tools follow its settings.
  await using server = await runServer({ socketPath, disabledTools: ['rename_node'] })
  await server.app()
  expect((await client.call('get_selection')).failed).toBe(false)
  const allowed = await client.toolNames()
  expect(allowed).toContain('get_selection')
  expect(allowed).not.toContain('rename_node')
}, 30_000)

describe('MCP tool registration policy updates', () => {
  test('adds and removes only the tools whose policy changed, and tells the client', async () => {
    const server = new McpServer({ name: 'policy-test', version: '0.0.0' })
    const registration = registerTools(server, {
      policy: stdioToolPolicy(null, {}),
      sendRPC: async () => ({ ok: true, result: {} })
    })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    let listChanged = 0
    const client = new Client(
      { name: 'policy-test-client', version: '0.0.0' },
      {
        listChanged: {
          tools: {
            autoRefresh: false,
            debounceMs: 0,
            onChanged: () => {
              listChanged++
            }
          }
        }
      }
    )
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
    try {
      const names = async () => (await client.listTools()).tools.map((tool) => tool.name)
      expect(await names()).toContain('rename_node')

      registration.applyPolicy(
        stdioToolPolicy({ disabledTools: ['rename_node'], scope: 'document' }, {})
      )
      expect(await names()).not.toContain('rename_node')

      registration.applyPolicy(stdioToolPolicy({ disabledTools: [], scope: 'selection' }, {}))
      const selection = await names()
      expect(selection).toContain('get_selection')
      expect(selection).toContain('get_node')
      expect(selection).not.toContain('create_shape')
      expect(listChanged).toBeGreaterThan(0)
    } finally {
      await client.close()
      await server.close()
    }
  })

  test('the environment overrides disabled tools and only narrows the scope', () => {
    const app = { disabledTools: ['rename_node'], scope: 'document' as const }
    expect(stdioToolPolicy(app, {}).disabledTools).toEqual(['rename_node'])
    expect(stdioToolPolicy(app, { KALKA_MCP_DISABLED_TOOLS: 'delete_node' }).disabledTools).toEqual(
      ['delete_node']
    )
    expect(stdioToolPolicy(app, { KALKA_MCP_SCOPE: 'selection' }).scope).toBe('selection')
    expect(stdioToolPolicy({ disabledTools: [], scope: 'selection' }, {}).scope).toBe('selection')
    expect(stdioToolPolicy(null, {})).toEqual({
      allowEval: false,
      disabledTools: [],
      scope: 'document'
    })
  })
})
