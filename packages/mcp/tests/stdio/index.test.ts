import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { fromUint8Array } from 'js-base64'
import * as v from 'valibot'

import { SceneGraph } from '@kalka/scene-graph'

import { expectDefined } from '../helpers/assert'
import {
  graphWithDefaultNames,
  unsavedDocumentList,
  type ClientAnswers
} from '../helpers/interaction'
import { MOCK_DOCUMENT, type MockBrowser } from '../helpers/mock-browser'
import { runServer, SERVER_TOKEN, type RunningServer } from '../helpers/running-server'
import { startStdioClient, type StdioClient } from '../helpers/stdio-client'

const FRAME = { type: 'FRAME', x: 10, y: 20, width: 200, height: 100 }
const Layer = v.object({ id: v.string(), name: v.string(), type: v.string() })

/** A stdio client told the socket and the token of `server`, once it has found it. */
async function connectTo(server: RunningServer, answers?: ClientAnswers) {
  const { socketPath } = server.handle
  const client = await startStdioClient({ socketPath, authToken: SERVER_TOKEN, answers })
  return client.foundServer()
}

describe('a client of the stdio bridge', () => {
  let server: RunningServer
  let app: MockBrowser
  let client: StdioClient

  beforeAll(async () => {
    server = await runServer({ disabledTools: ['rename_node'] })
    app = await server.app()
    client = await connectTo(server)
  }, 15_000)
  afterAll(async () => {
    await client[Symbol.asyncDispose]()
    await server[Symbol.asyncDispose]()
  })
  beforeEach(() => {
    app.requests.length = 0
  })

  test('is offered the tools the app allows, each for a document it may name', async () => {
    const tools = await client.tools()
    for (const name of [
      'create_shape',
      'get_page_tree',
      'save_file',
      'list_documents',
      'get_codegen_prompt',
      'get_metadata',
      'get_variable_defs',
      'search_design_system'
    ]) {
      expect(tools.has(name)).toBe(true)
    }
    expect(tools.has('rename_node')).toBe(false)
    expect(tools.size).toBeGreaterThan(30)
    expect(tools.get('create_shape')?.inputSchema.properties).toContainAnyKeys(['document_id'])
    expect(tools.get('create_shape')?.inputSchema.properties).toContainAnyKeys(['page_id'])
  })

  test('changes the open document, one call after another', async () => {
    const layer = await client.ask(Layer, 'create_shape', { ...FRAME, name: 'StdioFrame' })
    expect(layer).toMatchObject({ type: 'FRAME', name: 'StdioFrame' })
    expect(app.graph.getNode(layer.id)?.width).toBe(200)

    await client.call('delete_node', { id: layer.id })
    expect(app.graph.getNode(layer.id)).toBeUndefined()
  })

  test('names a document and a page next to the arguments of the tool, not among them', async () => {
    const target = { document_id: 'doc-1', page_id: 'page-1' }
    const { failed } = await client.call('create_shape', { ...target, ...FRAME })
    expect(failed).toBe(false)
    const call = app.requests.find(({ command }) => command === 'tool')?.args
    expect(call).toMatchObject({ name: 'create_shape', ...target })
    const { args } = call as { args: Record<string, unknown> }
    expect(args).toMatchObject(FRAME)
    expect(args).not.toContainAnyKeys(['document_id', 'page_id'])
  })

  test('gets a returned file with a link to it and the document it is from', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    app.toolResults.set('get_screenshot', {
      mimeType: 'image/png',
      base64: fromUint8Array(png),
      byteLength: png.length
    })
    const { content, isError } = await client.sdk.callTool({
      name: 'get_screenshot',
      arguments: {}
    })
    expect(isError).not.toBe(true)
    expect(content[0]?.type).toBe('image')

    const link = expectDefined(
      content.find((part) => part.type === 'resource_link'),
      'link to the file'
    )
    expect(new Uint8Array(await (await fetch(link.uri)).arrayBuffer())).toEqual(png)

    const last = content.at(-1)
    expect(last?.type === 'text' ? JSON.parse(last.text) : null).toMatchObject({
      target: { documentId: MOCK_DOCUMENT.documentId }
    })
  })

  test('lists and saves the open documents, and reads the code generation guide', async () => {
    const Documents = v.object({ documents: v.array(v.looseObject({ id: v.string() })) })
    const { documents } = await client.ask(Documents, 'list_documents')
    expect(documents[0]).toMatchObject({
      id: MOCK_DOCUMENT.documentId,
      current_page_id: app.graph.getPages()[0]?.id
    })
    expect(await client.ask(v.object({ saved: v.boolean() }), 'save_file')).toEqual({ saved: true })
    const guide = await client.ask(v.object({ prompt: v.string() }), 'get_codegen_prompt')
    expect(guide.prompt.length).toBeGreaterThan(100)
  })

  test('is spared protocol messages on stderr', async () => {
    await client.call('create_shape', FRAME)
    expect(client.log).not.toBe('')
    expect(client.log).not.toContain('"jsonrpc"')
    expect(client.log).not.toContain('"method"')
  })
})

test('a bridge that found the server still says when no document is open there', async () => {
  // No app ever attaches: the default wait would only make this slower.
  await using server = await runServer({ appWaitTimeoutMs: 50 })
  await using client = await connectTo(server)
  expect(client.log).toContain('document availability is checked per tool call')

  const { failed, text } = await client.call('get_current_page')
  expect(failed).toBe(true)
  expect(text).toContain('Kalka app is not connected')
  expect(text).toContain('no document is open')
}, 30_000)

describe('a server that asks the client of a stdio bridge', () => {
  /** Connects a client that answers as told, to an app that opened `graph`. */
  async function connectAsking(answers: ClientAnswers, graph = new SceneGraph()) {
    const server = await runServer()
    const app = await server.app(graph)
    const client = await connectTo(server, answers)
    const closings = () =>
      app.requests.filter(({ command }) => command === 'close_file').map(({ args }) => args)
    const dispose = async () => {
      await client[Symbol.asyncDispose]()
      await server[Symbol.asyncDispose]()
    }
    const leaveUnsaved = () =>
      app.commandResults.set('list_documents', unsavedDocumentList('/designs/mock.fig'))
    return { client, asked: client.asked, leaveUnsaved, closings, [Symbol.asyncDispose]: dispose }
  }

  test('lets the user decide about unsaved changes', async () => {
    await using asking = await connectAsking({ form: { unsaved: 'save' } })
    asking.leaveUnsaved()
    const { closed } = await asking.client.ask(v.object({ closed: v.boolean() }), 'close_file')
    expect(closed).toBe(true)
    expect(asking.asked.forms).toHaveLength(1)
    expect(asking.closings()).toEqual([{ unsaved: 'save' }])
  }, 20_000)

  test('names layers with the model of the client', async () => {
    const { graph, buttonId } = graphWithDefaultNames()
    const model = JSON.stringify({ [buttonId]: 'Trial button' })
    await using asking = await connectAsking({ model }, graph)
    const { renamed } = await asking.client.ask(v.object({ renamed: v.number() }), 'name_layers')
    expect(renamed).toBe(1)
    expect(asking.asked.prompts).toHaveLength(1)
    expect(graph.getNode(buttonId)?.name).toBe('Trial button')
  }, 20_000)

  test('asks nothing of one that can do neither, and offers it no naming tool', async () => {
    await using asking = await connectAsking({})
    asking.leaveUnsaved()
    expect(await asking.client.toolNames()).not.toContain('name_layers')
    await asking.client.call('close_file')
    expect(asking.closings()).toEqual([{}])
  }, 20_000)
})
