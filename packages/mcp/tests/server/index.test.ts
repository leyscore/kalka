import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { MCP_AGENT_HEADER, MCP_READ_ONLY_HEADER } from '@kalka/core/constants'

import { startServer } from '../../src/server'
import { createToolDescriptors, getMCPToolDefinitions } from '../../src/tool/manifest'
import type { ToolDescriptor } from '../../src/tool/metadata'
import { expectDefined } from '../helpers/assert'
import { type MockBrowser } from '../helpers/mock-browser'
import {
  expectSoon,
  runServer,
  type ConnectedClient,
  type RunningServer
} from '../helpers/running-server'

const RECTANGLE = { type: 'RECTANGLE', x: 0, y: 0, width: 50, height: 50 }
const FRAME = { type: 'FRAME', x: 0, y: 0, width: 100, height: 100 }

const Count = v.object({ count: v.number() })
const Layer = v.object({ id: v.string(), name: v.string(), type: v.string() })

/** The arguments of the first tool call the app received. */
const firstToolCall = (app: MockBrowser) =>
  app.requests.find(({ command }) => command === 'tool')?.args

const commands = (app: MockBrowser) => app.requests.map(({ command }) => command)

test('refuses an app wait that no timer can hold', async () => {
  await expect(startServer({ appWaitTimeoutMs: -1 })).rejects.toThrow(RangeError)
  await expect(startServer({ appWaitTimeoutMs: 1.5 })).rejects.toThrow(
    'appWaitTimeoutMs must be a safe integer'
  )
})

describe('the tool catalog', () => {
  const described = (allowEval: boolean) =>
    new Map(createToolDescriptors(allowEval).map((tool) => [tool.name, tool]))

  test('states effect, capabilities and availability apart from each other', () => {
    const catalog = described(true)
    const expected: Record<string, Partial<ToolDescriptor>> = {
      get_page_tree: { effect: 'read' },
      switch_page: { effect: 'read' },
      viewport_set: { effect: 'read' },
      export_image: { effect: 'read' },
      activate_document: { effect: 'read' },
      open_file: { effect: 'read', capabilities: ['filesystem:read', 'document:read'] },
      save_file: { effect: 'write' },
      close_file: { effect: 'write' },
      update_node: { effect: 'write' },
      redo: { effect: 'write' },
      undo: { capabilities: ['document:write'] },
      new_document: { capabilities: ['document:write', 'filesystem:write'] },
      get_settings: { capabilities: ['settings:read'] },
      list_settings: { capabilities: ['settings:read'] },
      update_settings: { capabilities: ['settings:write'] },
      eval: { availability: 'eval' }
    }
    for (const [name, facts] of Object.entries(expected)) {
      expect(catalog.get(name)).toMatchObject(facts)
    }
    expect(catalog.get('eval')?.capabilities).toContain('code:execute')
  })

  test("has Figma's use_figma without eval, so that Figma agents need no setup", () => {
    const tool = described(false).get('use_figma')
    expect(tool).toMatchObject({ availability: 'default', effect: 'write' })
    expect(tool?.capabilities).toContain('code:execute')
  })

  test('comes with the health report, for callers with the token that want it', async () => {
    await using server = await runServer()
    const brief = await server.health({}, '?tools=0')
    expect(brief.status).toBe('no_app')
    expect(brief.tools).toBeUndefined()
    expect((await server.health()).tools?.length).toBeGreaterThan(0)
    expect((await server.health({ token: null })).tools).toBeUndefined()
  })

  test('leaves out a tool that is not meant for MCP, from the report and the list', async () => {
    const hidden = expectDefined(
      getMCPToolDefinitions().find(({ name }) => name === 'get_page_tree'),
      'tool to hide'
    )
    const { exposure } = hidden
    hidden.exposure = { ...exposure, mcp: false }
    try {
      expect(described(false).has(hidden.name)).toBe(false)
      await using server = await runServer()
      const client = await server.client()
      expect(await client.toolNames()).not.toContain(hidden.name)
    } finally {
      hidden.exposure = exposure
    }
  })

  test('drops disabled tools from the list, and reports them as disabled', async () => {
    const disabledTools = ['create_shape', 'list_documents']
    await using server = await runServer({ disabledTools })
    const names = await (await server.client()).toolNames()
    const reported = new Map(
      (await server.health()).tools?.map((tool) => [tool.name, tool.enabled])
    )
    for (const [name, enabled] of [
      ['create_shape', false],
      ['list_documents', false],
      ['get_page_tree', true]
    ] as const) {
      expect(names.includes(name)).toBe(enabled)
      expect(reported.get(name)).toBe(enabled)
    }
  })
})

describe('the tools listed to a client', () => {
  let server: RunningServer
  let tools: Awaited<ReturnType<ConnectedClient['tools']>>

  beforeAll(async () => {
    server = await runServer()
    await server.app()
    tools = await (await server.client()).tools()
  })
  afterAll(() => server[Symbol.asyncDispose]())

  const hints = (name: string) => tools.get(name)?.annotations

  test('are all those that need no folder, eval or sampling', () => {
    const expected = createToolDescriptors(false).filter(
      // Only a client that lends its model is offered name_layers.
      ({ availability, name }) => availability === 'default' && name !== 'name_layers'
    )
    expect([...tools.keys()].sort()).toEqual(expected.map(({ name }) => name).sort())
  })

  test('have a description, a schema, and all that plugin directories ask for', () => {
    // Claude's connectors directory and ChatGPT's plugin review want a title and every hint.
    for (const { name, description, inputSchema, annotations } of tools.values()) {
      expect(name.length).toBeLessThanOrEqual(64)
      expect(description).toBeTruthy()
      expect(inputSchema).toBeDefined()
      expect(annotations?.title).toBeTruthy()
      for (const hint of ['readOnlyHint', 'destructiveHint', 'openWorldHint'] as const) {
        expect(annotations?.[hint]).toBeBoolean()
      }
      if (annotations?.readOnlyHint) expect(annotations.destructiveHint).toBe(false)
    }
  })

  test('say what they change', () => {
    expect(hints('get_page_tree')).toMatchObject({
      title: 'Get page tree',
      readOnlyHint: true,
      destructiveHint: false
    })
    expect(hints('get_jsx')?.title).toBe('Get JSX')
    expect(hints('update_node')).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    expect(hints('create_shape')?.destructiveHint).toBe(false)
    // Imported tokens may replace those of the document.
    expect(hints('import_design_tokens')?.destructiveHint).toBe(true)
    // A reply or a review state changes what others see, though no layer.
    expect(hints('resolve_comment')).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    // Reading the comments takes those that wait for an agent.
    expect(hints('get_comments')).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    // The agent cannot foresee what the person answers.
    expect(hints('ask_user')?.openWorldHint).toBe(true)
  })

  test('export to the client alone when the server shares no folder', () => {
    expect(hints('export_svg')?.readOnlyHint).toBe(true)
    expect(tools.get('export_svg')?.inputSchema.properties).not.toHaveProperty('path')
  })

  test("include those named after Figma's", () => {
    for (const name of ['get_metadata', 'get_variable_defs', 'search_design_system']) {
      expect(tools.has(name)).toBe(true)
    }
  })
})

describe('calls to the document of the app', () => {
  async function openDocument() {
    const server = await runServer()
    const app = await server.app()
    const client = await server.client()
    const create = (args: Record<string, unknown>) => client.ask(Layer, 'create_shape', args)
    return { app, client, create, graph: app.graph, [Symbol.asyncDispose]: () => close(server) }
  }
  const close = (server: RunningServer) => server[Symbol.asyncDispose]()

  test('create and delete layers there', async () => {
    await using document = await openDocument()
    const frame = await document.create({ ...FRAME, name: 'Test' })
    expect(frame).toMatchObject({ type: 'FRAME', name: 'Test' })
    expect(document.graph.getNode(frame.id)?.name).toBe('Test')

    await document.client.call('delete_node', { id: frame.id })
    const missing = await document.client.call('get_node', { id: frame.id })
    expect(missing.text).toContain('not found')
  })

  test('edit a layer, and refuse arguments the tool does not take', async () => {
    await using document = await openDocument()
    const { id } = await document.create(RECTANGLE)
    const fill = await document.client.call('set_fill', { id, color: '#00ff00' })
    expect(fill.failed).toBe(false)

    const update = await document.client.call('update_node', { id, properties: { x: 0, y: 500 } })
    expect(update.failed).toBe(true)
    expect(document.graph.getNode(id)?.y).toBe(0)
  })

  test('read the page as a tree, by type, or as Figma describes it', async () => {
    await using document = await openDocument()
    const outlined = await document.create({ ...FRAME, name: 'Outlined' })
    await document.create(RECTANGLE)
    await document.create(FRAME)

    const { client } = document
    const tree = await client.ask(v.object({ children: v.array(Layer) }), 'get_page_tree')
    expect(tree.children.map(({ name }) => name)).toContain('Outlined')

    const frames = await client.ask(Count, 'find_nodes', { type: 'FRAME' })
    expect(frames.count).toBe(2)

    const nodeId = outlined.id
    const { xml } = await client.ask(v.object({ xml: v.string() }), 'get_metadata', { nodeId })
    expect(xml).toContain('name="Outlined"')
  })

  test("run Figma's scripts though eval is off", async () => {
    await using document = await openDocument()
    const Script = v.object({ result: v.object({ id: v.string() }) })
    const { result } = await document.client.ask(Script, 'use_figma', {
      fileKey: 'ignored',
      code: "const frame = figma.createFrame(); frame.name = 'From Figma'; return { id: frame.id }"
    })
    expect(document.graph.getNode(result.id)?.name).toBe('From Figma')
  })

  test('hand out the code generation guide', async () => {
    await using document = await openDocument()
    const Guide = v.object({ prompt: v.string() })
    const { prompt } = await document.client.ask(Guide, 'get_codegen_prompt')
    expect(prompt.length).toBeGreaterThan(100)
  })

  test('sent as raw RPC reach the app as written', async () => {
    await using server = await runServer()
    const app = await server.app()
    const args = {
      jsx: "<Frame w={100} h={100} fill={designVar('Brand/primary')} />",
      replace_id: '0:1',
      insert_index: 0
    }
    await server.rpc('tool', { name: 'render', args })
    // The app renders the JSX itself: a tree made here would lose the variable references.
    expect(firstToolCall(app)).toEqual({ name: 'render', args })
  })
})

describe('a server that shares only the selection', () => {
  test('lists the tools that read it', async () => {
    await using server = await runServer({ scope: 'selection' })
    const names = await (await server.client()).toolNames()
    expect(names.sort()).toEqual([
      'describe',
      'export_image',
      'find_nodes',
      'get_metadata',
      'get_node',
      'get_page_tree',
      'get_selection',
      'get_variable_defs'
    ])
  })

  test('stamps each call with the scope, for the app to enforce', async () => {
    await using server = await runServer({ scope: 'selection' })
    const app = await server.app()
    await (await server.client()).call('get_selection')
    expect(firstToolCall(app)).toMatchObject({ name: 'get_selection', scope: 'selection' })
  })

  test('writes no export to a file', async () => {
    await using server = await runServer({ scope: 'selection' })
    const app = await server.app()
    const client = await server.client()
    const { failed } = await client.call('export_image', { path: 'selection.png' })
    expect(failed).toBe(true)
    expect(commands(app)).not.toContain('tool')
  })

  test('holds raw RPC to the same tools', async () => {
    await using server = await runServer({ scope: 'selection' })
    const app = await server.app()
    const answer = async (command: string, args: object): Promise<unknown> =>
      (await server.rpc(command, args)).json()

    expect(await answer('update_settings', { mcp: {} })).toMatchObject({ ok: false })
    expect(await answer('tool', { name: 'delete_node', args: { id: '0:1' } })).toMatchObject({
      ok: false
    })
    expect(commands(app)).not.toContain('update_settings')

    await answer('tool', { name: 'get_node', args: { id: '0:1' } })
    expect(firstToolCall(app)).toMatchObject({ name: 'get_node', scope: 'selection' })
  })
})

describe('sessions the app shows as agents', () => {
  const agentIn = (app: MockBrowser) =>
    (firstToolCall(app) as { agent: { kind: string; client?: string; session: string } }).agent

  test('are named by their client', async () => {
    await using server = await runServer()
    const app = await server.app()
    await (await server.client({ name: 'some-editor' })).call('get_page_tree')
    const { kind, client, session } = agentIn(app)
    expect([kind, client]).toEqual(['mcp', 'some-editor'])
    expect(session).toBeString()
  })

  test("of the app's own chat say so, and the app hears when they end", async () => {
    await using server = await runServer()
    const app = await server.app()
    const client = await server.client({ headers: { [MCP_AGENT_HEADER]: 'acp' } })
    await client.call('get_page_tree')
    const { kind, session } = agentIn(app)
    expect(kind).toBe('acp')

    await client.transport.terminateSession()
    // The notice may reach the app after the client has its answer.
    await expectSoon(() => commands(app).includes('agent_session_closed'), 'the closing notice')
    expect(app.requests.at(-1)?.args).toEqual({ session })
  })

  test('that only look are offered no tool that changes something', async () => {
    await using server = await runServer()
    await server.app()
    const headers = { [MCP_AGENT_HEADER]: 'acp', [MCP_READ_ONLY_HEADER]: '1' }
    const client = await server.client({ headers })
    const { tools } = await client.sdk.listTools()
    const names = tools.map(({ name }) => name)
    expect(names).toContain('get_page_tree')
    for (const changing of ['render', 'write_html', 'save_file', 'undo', 'update_settings'])
      expect(names).not.toContain(changing)
    // Reading the comments marks those that wait as taken, and an agent that only looks may.
    const traced = tools.filter(({ annotations }) => !annotations?.readOnlyHint)
    expect(traced.map(({ name }) => name)).toEqual(['get_comments'])
  })
})
