import { expect, test } from 'bun:test'

import {
  availableSuggestedMCPConnections,
  SUGGESTED_MCP_CONNECTIONS,
  suggestedMCPConnectionDraft
} from '@/app/integrations/mcp/suggested'

import { expectDefined } from '#tests/helpers/assert'
import { httpConnection } from '#tests/helpers/mcp/connections'

test('a library is suggested until a connection uses its server, whatever its name', () => {
  const [first, ...others] = SUGGESTED_MCP_CONNECTIONS
  const mine = httpConnection({
    name: 'Mine',
    enabled: false,
    transport: { type: 'streamable-http', url: `${first.url.toUpperCase()}/` }
  })
  expect(availableSuggestedMCPConnections([])).toEqual([first, ...others])
  expect(availableSuggestedMCPConnections([mine])).toEqual(others)
})

test('a suggestion fills in a new connection that is on', () => {
  const suggestion = expectDefined(
    SUGGESTED_MCP_CONNECTIONS.find(({ paid }) => paid),
    'a paid library'
  )
  expect(suggestedMCPConnectionDraft(suggestion)).toEqual({
    id: null,
    name: suggestion.name,
    transportType: 'streamable-http',
    url: suggestion.url,
    command: '',
    enabled: true,
    authenticationType: 'oauth'
  })
})
