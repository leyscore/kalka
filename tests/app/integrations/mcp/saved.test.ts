import { describe, expect, test } from 'bun:test'

import { parseMCPConnectionSettings } from '@/app/integrations/mcp/saved'
import { mcpCredentialRef } from '@/app/integrations/mcp/secrets'

import { httpConnection } from '#tests/helpers/mcp/connections'

const read = (...connections: unknown[]) =>
  parseMCPConnectionSettings({ version: 1, connections }).connections

describe('saved MCP connections', () => {
  test('come back as they were saved', () => {
    const board = httpConnection({
      authentication: { type: 'oauth', credentialRef: mcpCredentialRef('mcp-board', 'oauth') }
    })
    const local = httpConnection({
      id: 'mcp-local',
      name: 'Local',
      transport: { type: 'stdio', command: 'node', args: ['server.js', '--port', '1'] },
      authentication: { type: 'env', credentialRef: mcpCredentialRef('mcp-local', 'env') }
    })
    expect(read(board, local)).toEqual([board, local])
  })

  test('settings of another shape are none at all', () => {
    for (const saved of [null, 'text', { version: 2, connections: [httpConnection()] }]) {
      expect(parseMCPConnectionSettings(saved)).toEqual({ version: 1, connections: [] })
    }
  })

  test('one that cannot be used is left out, and the others stay', () => {
    const { authentication: _, ...unsigned } = httpConnection()
    expect(
      read(
        null,
        httpConnection({ id: 'mcp-../../other-app' }),
        httpConnection({ name: '  ' }),
        { ...httpConnection(), transport: { type: 'streamable-http', url: 'file:///etc/hosts' } },
        { ...httpConnection(), transport: { type: 'stdio', command: ' ', args: [] } },
        unsigned
      )
    ).toEqual([httpConnection()])
  })

  test('a name is used once, and never one of the built-in server', () => {
    const saved = read(
      httpConnection({ id: 'mcp-1', name: 'KALKA' }),
      httpConnection({ id: 'mcp-2', name: 'Open-Pencil' }),
      httpConnection({ id: 'mcp-3', name: 'Board' }),
      httpConnection({ id: 'mcp-4', name: 'board' }),
      httpConnection({ id: 'mcp-3', name: 'Again' })
    )
    expect(saved.map(({ id }) => id)).toEqual(['mcp-3'])
  })

  test('is tidied up: blanks around text, a name too long, a switch that is neither', () => {
    const [connection] = read({
      ...httpConnection({ name: ` ${'n'.repeat(90)} ` }),
      enabled: 'yes',
      transport: { type: 'streamable-http', url: ' https://board.example.com/mcp ' }
    })
    expect(connection).toEqual(httpConnection({ name: 'n'.repeat(80), enabled: false }))
  })

  test('loses a secret that is not its own, or that its transport cannot use', () => {
    const signedWith = (credentialRef: unknown, type = 'bearer') =>
      read({ ...httpConnection(), authentication: { type, credentialRef } })[0].authentication
    const own = mcpCredentialRef('mcp-board', 'bearer')
    expect(signedWith(own)).toEqual({ type: 'bearer', credentialRef: own })
    for (const other of [
      mcpCredentialRef('mcp-other', 'bearer'),
      mcpCredentialRef('mcp-board', 'oauth'),
      undefined
    ]) {
      expect(signedWith(other)).toEqual({ type: 'none' })
    }
    expect(signedWith(mcpCredentialRef('mcp-board', 'env'), 'env')).toEqual({ type: 'none' })
  })
})
