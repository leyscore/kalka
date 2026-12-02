import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'
import * as Y from 'yjs'

import { createGraphPeer, type GraphPeer } from '@kalka/core/collab'

import {
  createDocumentSession,
  createHostedMCP,
  hostedTools,
  needsAppMessage,
  REFLOW_NOTE,
  type DocumentSession,
  type DrawLayers,
  type HostedDocumentInfo
} from '#mcp/hosted/index'

const Meta = v.optional(v.record(v.string(), v.unknown()))

const RPCReply = v.object({
  result: v.optional(
    v.object({
      tools: v.optional(v.array(v.object({ name: v.string(), _meta: Meta }))),
      content: v.optional(
        v.array(
          v.looseObject({
            type: v.string(),
            text: v.optional(v.string()),
            data: v.optional(v.string())
          })
        )
      ),
      isError: v.optional(v.boolean()),
      _meta: Meta
    })
  )
})
type ToolReply = NonNullable<v.InferOutput<typeof RPCReply>['result']>

/** A member's tab in the room: it shares the document and sees the agent's edits. */
async function memberTab(): Promise<GraphPeer> {
  const member = createGraphPeer()
  member.share()
  await member.flush()
  return member
}

/**
 * A server with documents kept as rooms, each edited by the agent through its own graph peer, as
 * a server's Durable Object does: tools run on the peer's graph, and edits go to the member.
 */
async function server(names: string[], draw?: DrawLayers) {
  const rooms = new Map<
    string,
    { info: HostedDocumentInfo; member: GraphPeer; agent: GraphPeer; session: DocumentSession }
  >()
  for (const [index, name] of names.entries()) {
    const member = await memberTab()
    const agent = createGraphPeer()
    agent.receive(Y.encodeStateAsUpdateV2(member.ydoc))
    await agent.flush()
    const id = `doc-${index + 1}`
    rooms.set(id, {
      info: { id, name, canEdit: true },
      member,
      agent,
      session: createDocumentSession({ graph: agent.graph, draw })
    })
  }
  const host = createHostedMCP({
    listDocuments: async () => [...rooms.values()].map((room) => room.info),
    async runTool(documentId, name, args, pageId) {
      const room = rooms.get(documentId)
      if (!room) return { content: [{ type: 'text', text: 'No such document' }], isError: true }
      const { result, changed } = await room.session.run(name, args, pageId)
      const update = changed ? await room.agent.flush() : null
      if (update) room.member.receive(update)
      return result
    }
  })
  let id = 0
  const rpc = async (method: string, params: Record<string, unknown> = {}) => {
    const response = await host.handle(
      new Request('https://kalka.example/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18'
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })
      })
    )
    expect(response.status).toBe(200)
    return v.parse(v.pipe(v.string(), v.parseJson(), RPCReply), await response.text()).result
  }
  const call = async (name: string, args: Record<string, unknown>): Promise<ToolReply> =>
    (await rpc('tools/call', { name, arguments: args })) ?? {}
  return { rpc, call, rooms }
}

function text(reply: ToolReply): string {
  return reply.content?.[0]?.text ?? ''
}

function parsed<T extends v.GenericSchema>(schema: T, reply: ToolReply): v.InferOutput<T> {
  return v.parse(v.pipe(v.string(), v.parseJson(), schema), text(reply))
}

const Layer = v.looseObject({ id: v.string(), name: v.string() })

describe('hosted MCP server', () => {
  test('lists the documents and the Core tools, each with the route it takes', async () => {
    const { rpc, call } = await server(['Boulangerie', 'Autre'])
    const tools = (await rpc('tools/list'))?.tools ?? []
    expect(tools.map((tool) => tool.name)).toEqual([
      'list_documents',
      ...hostedTools().map((def) => def.name)
    ])
    const route = (name: string) => tools.find((tool) => tool.name === name)?._meta?.['kalka/route']
    expect(tools.map((tool) => tool.name)).not.toContain('eval')
    expect(route('get_node')).toBe('graph')
    expect(route('write_html')).toBe('reflow')
    expect(route('get_screenshot')).toBe('browser')

    const listed = parsed(v.object({ documents: v.array(Layer) }), await call('list_documents', {}))
    expect(listed.documents.map((document) => document.name)).toEqual(['Boulangerie', 'Autre'])
  })

  test('asks which document when there are several', async () => {
    const { call } = await server(['Boulangerie', 'Autre'])
    const reply = await call('list_pages', {})
    expect(reply.isError).toBe(true)
    expect(text(reply)).toContain('document_id')
  })

  test('runs the testers’ flow, and the member sees each edit', async () => {
    const shots: string[][] = []
    const { call, rooms } = await server(['Boulangerie'], async (ids) => {
      shots.push(ids)
      return new Uint8Array([137, 80, 78, 71])
    })
    const room = rooms.get('doc-1')
    if (!room) throw new Error('missing room')

    const html = await call('write_html', {
      html: '<div id="Accueil" style="display:flex;flex-direction:column;width:390px;padding:24px;gap:16px;background:#fff6e5"><h1>Boulangerie Ley</h1><button id="Commander" style="background:#c08040;color:#fff;padding:12px 20px">Commander</button></div>'
    })
    expect(html.isError).toBeUndefined()
    expect(html.content?.at(-1)?.text).toBe(REFLOW_NOTE)
    const accueil = [...room.member.graph.getAllNodes()].find((node) => node.name === 'Accueil')
    expect(accueil).toBeDefined()

    const tree = parsed(
      v.object({ children: v.array(v.looseObject({ name: v.string() })) }),
      await call('node_children', { id: accueil?.id ?? '' })
    )
    expect(tree.children.map((child) => child.name)).toContain('Commander')

    const button = [...room.agent.graph.getAllNodes()].find((node) => node.name === 'Commander')
    const fill = await call('set_fill', { id: button?.id ?? '', color: '#704020' })
    expect(fill.isError).toBeUndefined()
    const seen = room.member.graph.getNode(button?.id ?? '')?.fills[0]?.color
    expect(seen).toEqual({ r: 112 / 255, g: 64 / 255, b: 32 / 255, a: 1 })

    const collection = await call('create_collection', { name: 'Couleurs' })
    const { id: collectionId } = parsed(v.looseObject({ id: v.string() }), collection)
    await call('create_variable', {
      name: 'Farine',
      type: 'COLOR',
      collection_id: collectionId,
      value: '#FFF6E5'
    })
    const found = await call('find_variables', { query: 'Farine' })
    expect(text(found)).toContain('Farine')
    expect([...room.member.graph.variables.values()].map((variable) => variable.name)).toContain(
      'Farine'
    )

    const shot = await call('get_screenshot', { id: accueil?.id ?? '' })
    expect(shot.isError).toBeUndefined()
    expect(shot.content?.[0]?.type).toBe('image')
    expect(shots).toEqual([[accueil?.id ?? '']])
  })

  test('says which tools need the app when the server cannot draw', async () => {
    const { call } = await server(['Boulangerie'])
    const reply = await call('get_screenshot', {})
    expect(reply.isError).toBe(true)
    expect(text(reply)).toBe(needsAppMessage('get_screenshot'))
  })
})
