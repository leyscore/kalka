import { expect, test } from 'bun:test'

import { isToolEnabled, narrowestScope, parseToolScope } from '@kalka/mcp/tools'

test('the scope is the document unless the setting says otherwise', () => {
  const read = [undefined, ' ', 'document', 'selection'].map(parseToolScope)
  expect(read).toEqual(['document', 'document', 'document', 'selection'])
  expect(() => parseToolScope('page')).toThrow('KALKA_MCP_SCOPE')
})

test('sharing the selection leaves its tools, less those turned off', () => {
  const policy = { allowEval: false, disabledTools: ['describe'], scope: 'selection' as const }
  const enabled = ['get_node', 'delete_node', 'list_documents', 'describe'].filter((name) =>
    isToolEnabled(
      {
        name,
        description: '',
        effect: 'read',
        availability: 'default',
        capabilities: [],
        enabled: true
      },
      policy
    )
  )
  expect(enabled).toEqual(['get_node'])
})

test('either side can narrow what a client reaches, and neither can widen it', () => {
  expect(narrowestScope('selection', 'document')).toBe('selection')
  expect(narrowestScope('document', 'selection')).toBe('selection')
  expect(narrowestScope('document', 'document')).toBe('document')
})
