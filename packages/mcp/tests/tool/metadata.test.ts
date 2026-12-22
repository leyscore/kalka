import { expect, test } from 'bun:test'

import { parseToolDescriptor, type ToolDescriptor } from '@kalka/mcp/tools'

const TOOL: ToolDescriptor = {
  enabled: true,
  name: 'export_image',
  description: 'Exports a node as an image',
  effect: 'read',
  capabilities: ['document:read', 'filesystem:write'],
  availability: 'filesystem'
}

test('a tool is read as the server reports it, less what this version does not know', () => {
  expect(parseToolDescriptor({ ...TOOL, extra: 1 })).toEqual(TOOL)
})

test.each([
  { name: '' },
  { enabled: 'true' },
  { effect: 'delete' },
  { availability: 'always' },
  { capabilities: ['document:read', 'shell:run'] }
])('a tool with %p is not read, as the app could not act on it', (change) => {
  expect(parseToolDescriptor({ ...TOOL, ...change })).toBeNull()
})
