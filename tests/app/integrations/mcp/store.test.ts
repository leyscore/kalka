import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { createMCPConnectionDraft } from '@/app/integrations/mcp/draft'
import {
  mcpConnectionCredentialStatus,
  mcpCredentialRef,
  setMCPConnectionCredential
} from '@/app/integrations/mcp/secrets'
import {
  changeMCPConnection,
  mcpConnectionSettings,
  removeMCPConnection,
  saveMCPConnectionDraft
} from '@/app/integrations/mcp/store'
import type { MCPConnectionDraft } from '@/app/integrations/mcp/types'
import { createDeferred } from '@/app/runtime/deferred'
import { appCredentialServices } from '@/app/settings/credentials/app'

import { httpConnection, setMCPConnections } from '#tests/helpers/mcp/connections'

beforeEach(() => setMCPConnections())
afterEach(() => setMCPConnections())

const typed = (changes: Partial<MCPConnectionDraft>): MCPConnectionDraft => ({
  ...createMCPConnectionDraft(),
  name: 'Board',
  url: 'https://board.example.com/mcp',
  ...changes
})

describe('saving a connection', () => {
  test('a new one gets an id, stays off, and opens again as it was typed', () => {
    const saved = saveMCPConnectionDraft(typed({ name: ' Board ' }))
    expect(saved.id).toStartWith('mcp-')
    expect(saved).toEqual(httpConnection({ id: saved.id, enabled: false }))
    expect(mcpConnectionSettings.value.connections).toEqual([saved])
    expect(createMCPConnectionDraft(saved)).toEqual(typed({ id: saved.id }))
  })

  test('one opened from the list is replaced where it was', () => {
    setMCPConnections(httpConnection(), httpConnection({ id: 'mcp-second', name: 'Second' }))
    saveMCPConnectionDraft(typed({ id: 'mcp-board', name: 'Renamed' }))
    expect(mcpConnectionSettings.value.connections.map(({ name }) => name)).toEqual([
      'Renamed',
      'Second'
    ])
  })

  test('a server on this computer keeps its command line, and its secrets as environment', () => {
    const saved = saveMCPConnectionDraft(
      typed({
        transportType: 'stdio',
        command: 'npx -y "@acme/board server"',
        authenticationType: 'env'
      })
    )
    expect(saved.transport).toEqual({
      type: 'stdio',
      command: 'npx',
      args: ['-y', '@acme/board server']
    })
    expect(saved.authentication).toEqual({
      type: 'env',
      credentialRef: mcpCredentialRef(saved.id, 'env')
    })
    expect(createMCPConnectionDraft(saved).command).toBe("npx -y '@acme/board server'")
  })

  test('a way to sign in that the transport has no use for is dropped', () => {
    const local = typed({
      transportType: 'stdio',
      command: 'node a.js',
      authenticationType: 'oauth'
    })
    expect(saveMCPConnectionDraft(local).authentication).toEqual({ type: 'none' })
  })

  test.each([
    [{ name: ' ' }, 'name is required'],
    [{ name: 'n'.repeat(81) }, 'too long'],
    [{ name: 'Kalka' }, 'reserved'],
    [{ name: 'TAKEN' }, 'unique'],
    [{ url: 'http://board.example.com' }, 'HTTPS'],
    [{ transportType: 'stdio', command: 'node "a' }, 'command that starts'],
    [{ id: 'mcp-../../other' }, 'ID is invalid']
  ] as const)('%o is refused', (changes, reason) => {
    setMCPConnections(httpConnection({ id: 'mcp-taken', name: 'Taken' }))
    expect(() => saveMCPConnectionDraft(typed(changes))).toThrow(reason)
    expect(mcpConnectionSettings.value.connections).toHaveLength(1)
  })
})

describe('removing a connection', () => {
  test('forgets its secrets of every kind', async () => {
    setMCPConnections(httpConnection())
    await setMCPConnectionCredential('mcp-board', ' token ')
    await setMCPConnectionCredential('mcp-board', 'A=1', 'env')
    expect(await mcpConnectionCredentialStatus('mcp-board')).toBe('configured')

    await removeMCPConnection('mcp-board')
    expect(mcpConnectionSettings.value.connections).toEqual([])
    expect(await mcpConnectionCredentialStatus('mcp-board')).toBe('missing')
    expect(await mcpConnectionCredentialStatus('mcp-board', 'env')).toBe('missing')
  })

  test('keeps it when a secret could not be forgotten', async () => {
    setMCPConnections(httpConnection())
    const clear = spyOn(appCredentialServices.manager, 'clear').mockRejectedValue(
      new Error('Keychain locked')
    )
    try {
      await expect(removeMCPConnection('mcp-board')).rejects.toThrow('Keychain locked')
      expect(mcpConnectionSettings.value.connections).toEqual([httpConnection()])
    } finally {
      clear.mockRestore()
    }
  })
})

test('changes to one connection wait for each other; another connection does not wait', async () => {
  const steps: string[] = []
  const held = createDeferred<undefined>()
  const first = changeMCPConnection('mcp-board', async () => {
    await held.promise
    throw new Error('first failed')
  })
  const second = changeMCPConnection('mcp-board', async () => steps.push('second'))
  await changeMCPConnection('mcp-other', async () => steps.push('other'))
  expect(steps).toEqual(['other'])
  held.resolve(undefined)
  await expect(first).rejects.toThrow('first failed')
  await second
  expect(steps).toEqual(['other', 'second'])
})
