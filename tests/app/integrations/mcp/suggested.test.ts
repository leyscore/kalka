import { expect, test } from 'bun:test'

import {
  isReferenceLibrary,
  SUGGESTED_MCP_CONNECTIONS,
  suggestedMCPConnectionDraft
} from '@/app/integrations/mcp/suggested'

import { expectDefined } from '#tests/helpers/assert'
import { httpConnection } from '#tests/helpers/mcp/connections'

test('a connection is a library by the server it uses, whatever its name', () => {
  const [first] = SUGGESTED_MCP_CONNECTIONS
  const mine = httpConnection({
    name: 'Mine',
    enabled: false,
    transport: { type: 'streamable-http', url: `${first.url.toUpperCase()}/` }
  })
  expect(isReferenceLibrary(mine)).toBe(true)
  const other = httpConnection({ name: first.name })
  expect(isReferenceLibrary(other)).toBe(false)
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
