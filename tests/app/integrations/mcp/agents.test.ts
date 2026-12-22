import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { MCP_AGENT_HEADER } from '@kalka/core/constants'

import { buildPiMCPServers } from '@/app/integrations/mcp/pi'
import { buildACPMCPServers } from '@/app/integrations/mcp/runtime'
import {
  mcpAuthentication,
  mcpCredentialRef,
  setMCPConnectionCredential
} from '@/app/integrations/mcp/secrets'
import { appCredentialServices } from '@/app/settings/credentials/app'

import { captureACPSessionMCPServers } from '#tests/helpers/mcp/acp-session'
import { httpConnection, setMCPConnections } from '#tests/helpers/mcp/connections'

const signed = httpConnection({
  id: 'mcp-signed',
  name: 'Signed',
  authentication: mcpAuthentication('mcp-signed', 'streamable-http', 'bearer')
})

beforeEach(async () => {
  setMCPConnections(httpConnection(), httpConnection({ id: 'mcp-off', enabled: false }), signed)
  await setMCPConnectionCredential('mcp-signed', 'their-token')
})
afterEach(async () => {
  setMCPConnections()
  await appCredentialServices.manager.clear(mcpCredentialRef('mcp-signed', 'bearer'))
})

const url = 'https://board.example.com/mcp'
const kalka = expect.stringContaining('/mcp')

describe('the MCP servers an agent is given', () => {
  test('an ACP agent gets Kalka first, then the connections that are on', async () => {
    expect(await captureACPSessionMCPServers()).toEqual([
      {
        type: 'http',
        name: 'kalka',
        url: kalka,
        headers: [
          { name: MCP_AGENT_HEADER, value: 'acp' },
          { name: 'Authorization', value: 'Bearer built-in-token' }
        ]
      },
      { type: 'http', name: 'Board', url, headers: [] },
      {
        type: 'http',
        name: 'Signed',
        url,
        headers: [{ name: 'Authorization', value: 'Bearer their-token' }]
      }
    ])
  })

  test('the Pi harness gets them by name', async () => {
    expect(await buildPiMCPServers({ authorizationToken: 'built-in-token' })).toEqual({
      Board: { url, auth: false },
      Signed: { url, auth: false, headers: { Authorization: 'Bearer their-token' } },
      kalka: {
        url: kalka,
        auth: false,
        headers: { [MCP_AGENT_HEADER]: 'harness', Authorization: 'Bearer built-in-token' }
      }
    })
  })

  test('a connection whose token is gone says so instead of calling without it', async () => {
    await setMCPConnectionCredential('mcp-signed', '')
    await expect(buildACPMCPServers({ authorizationToken: null })).rejects.toThrow(
      'needs a bearer token'
    )
  })
})
