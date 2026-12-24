import { describe, expect, test } from 'bun:test'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { McpServer } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { registerTools } from '../../src/server'
import { getMCPToolDefinitions } from '../../src/tool/manifest'
import type { MCPToolScope } from '../../src/tool/scope'
import { SHORT_LIST_TOOLS, parseToolList } from '../../src/tool/short-list'

const Found = v.object({
  tools: v.array(v.object({ name: v.string(), input: v.looseObject({ type: v.string() }) })),
  also: v.optional(v.array(v.string())),
  names: v.optional(v.array(v.string()))
})

async function connect(policy: { disabledTools?: string[]; scope?: MCPToolScope } = {}) {
  const sent: Record<string, unknown>[] = []
  const server = new McpServer({ name: 'short-list', version: '0.0.0' })
  registerTools(server, {
    policy: { allowEval: false, disabledTools: [], scope: 'document', ...policy },
    toolList: 'short',
    sendRPC: async (body) => {
      sent.push(body)
      return { ok: true, result: { done: true } }
    }
  })
  const client = new Client({ name: 'short-list-client', version: '0.0.0' })
  const [near, far] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(far), client.connect(near)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const { content, isError } = await client.callTool({ name, arguments: args })
    const [first] = content as { text: string }[]
    return { isError: isError === true, text: first.text }
  }
  return {
    sent,
    call,
    find: async (query: string) =>
      v.parse(v.pipe(v.string(), v.parseJson(), Found), (await call('find_tools', { query })).text),
    names: async () => (await client.listTools()).tools.map((tool) => tool.name)
  }
}

describe('the short tool list', () => {
  test('holds the design tools and the way to the others', async () => {
    const names = await (await connect()).names()
    expect(new Set(names)).toEqual(new Set([...SHORT_LIST_TOOLS, 'find_tools', 'run_tool']))
    const known = new Set(getMCPToolDefinitions().map((tool) => tool.name))
    const core = [...SHORT_LIST_TOOLS].filter((name) => name !== 'list_documents')
    expect(core.filter((name) => !known.has(name))).toEqual([])
  })

  test('finds a tool by what it does or by its name, with the input to call it', async () => {
    const { find } = await connect()
    expect((await find('bind a variable')).tools.map((tool) => tool.name)).toContain(
      'bind_variable'
    )
    expect((await find('tablet and phone breakpoints')).tools[0].name).toBe('add_breakpoint')
    const named = await find('rename_node')
    expect(named.tools.map((tool) => tool.name)).toEqual(['rename_node'])
    expect(named.tools[0].input.type).toBe('object')
    expect((await find('zzzz')).names).toContain('create_shape')
  })

  test('runs a found tool as if it had been called itself', async () => {
    const { call, sent } = await connect()
    const { isError } = await call('run_tool', {
      name: 'rename_node',
      arguments: { id: '1:2', name: 'Hero', document_id: 'tab-1' }
    })
    expect(isError).toBe(false)
    expect(sent).toEqual([
      {
        command: 'tool',
        args: { document_id: 'tab-1', name: 'rename_node', args: { id: '1:2', name: 'Hero' } }
      }
    ])
  })

  test('refuses wrong arguments, unknown tools and tools the settings turn off', async () => {
    const { call, find, sent } = await connect({ disabledTools: ['rename_node'] })
    const wrong = await call('run_tool', { name: 'create_shape', arguments: { nope: 1 } })
    expect(wrong).toMatchObject({ isError: true })
    expect(wrong.text).toContain('Invalid arguments for create_shape')
    expect(await call('run_tool', { name: 'rename_node' })).toMatchObject({ isError: true })
    // Scripts stay behind their own setting.
    expect(await call('run_tool', { name: 'eval' })).toMatchObject({ isError: true })
    expect((await call('run_tool', { name: 'write_html' })).text).toContain('call it directly')
    expect((await find('rename_node')).tools.map((tool) => tool.name)).not.toContain('rename_node')
    expect(sent).toEqual([])
  })

  test('gives way to the selection scope, whose few tools are all listed', async () => {
    const names = await (await connect({ scope: 'selection' })).names()
    expect(names).toContain('find_nodes')
    expect(names).not.toContain('run_tool')
  })

  test('is what the environment asks for unless it says full', () => {
    expect(parseToolList(undefined)).toBe('short')
    expect(parseToolList(' full ')).toBe('full')
    expect(() => parseToolList('all')).toThrow('KALKA_MCP_TOOL_LIST')
  })
})
