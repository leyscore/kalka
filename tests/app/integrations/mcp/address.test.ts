import { expect, test } from 'bun:test'

import { validateMCPConnectionURL } from '@/app/integrations/mcp/address'

test.each([
  ['https://tools.example.com/mcp', 'tools.example.com'],
  ['http://localhost:4000/', 'localhost:4000'],
  ['http://127.0.0.1:4000/mcp', '127.0.0.1:4000'],
  ['http://[::1]:4000/mcp', '[::1]:4000']
])('%s is a server Kalka calls', (address, host) => {
  expect(validateMCPConnectionURL(address).host).toBe(host)
})

test.each([
  ['http://tools.example.com/mcp', 'must use HTTPS'],
  ['ftp://localhost/mcp', 'must use HTTPS'],
  ['https://me:pass@tools.example.com/mcp', 'cannot contain credentials'],
  ['', 'valid MCP server URL'],
  ['tools.example.com', 'valid MCP server URL'],
  [`https://tools.example.com/${'a'.repeat(2048)}`, 'valid MCP server URL']
])('%s is refused', (address, reason) => {
  expect(() => validateMCPConnectionURL(address)).toThrow(reason)
})
