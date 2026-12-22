import { once } from 'node:events'
import { type RequestOptions, request as httpRequest } from 'node:http'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'

import * as v from 'valibot'
import { WebSocket } from 'ws'

import {
  type SceneGraph,
  ALL_TOOLS,
  FigmaAPI,
  computeAllLayouts,
  executeRPCCommand
} from '@kalka/core'
import type { ToolDescriptor } from '@kalka/mcp/tools'
import { tokensFingerprint } from '@kalka/scene-graph'
import { randomHex } from '@kalka/scene-graph/random'

import { MCP_TEST_RUNTIME_DIR } from './discovery-isolation'

type Schema<T> = v.GenericSchema<unknown, T>

const parseJSON = <T>(json: string, schema: Schema<T>): T =>
  v.parse(v.pipe(v.string(), v.parseJson(), schema), json)

let sockets = 0

/**
 * A socket for one server of a test, never the one a running Kalka holds; null on Windows, where
 * the server listens on a port only.
 */
export function testSocketPath(): string | null {
  if (process.platform === 'win32') return null
  sockets += 1
  return join(MCP_TEST_RUNTIME_DIR, `s${sockets}.sock`)
}

// The server's health

const isTool = v.looseObject({ name: v.string(), enabled: v.boolean() })

const Health = v.object({
  status: v.string(),
  version: v.string(),
  authRequired: v.boolean(),
  discoveryPath: v.optional(v.string()),
  tools: v.optional(v.array(v.custom<ToolDescriptor>((tool) => v.is(isTool, tool))))
})

export type HealthResponse = v.InferOutput<typeof Health>

export const readHealth = async (response: Response): Promise<HealthResponse> =>
  parseJSON(await response.text(), Health)

/** Waits until the server knows that an app is connected, which it tells in its health. */
export async function waitForBrowserRegistration(port: number, timeoutMs = 5000): Promise<void> {
  const deadline = performance.now() + timeoutMs
  let latest = 'no answer'
  while (performance.now() < deadline) {
    // It may not be listening yet.
    const response = await fetch(`http://127.0.0.1:${port}/health`).catch(() => undefined)
    if (response) latest = (await readHealth(response)).status
    if (latest === 'ok') return
    await Bun.sleep(100)
  }
  throw new Error(`No app was registered in ${timeoutMs} ms; the server's status: ${latest}`)
}

// Requests

/**
 * Asks over Node's `http`, which unlike `fetch` takes a socket and any header. The body of the
 * answer is read as JSON when it is.
 */
async function ask(options: RequestOptions, body?: string) {
  const signal = AbortSignal.timeout(5000)
  const request = httpRequest({ ...options, signal })
  request.end(body)
  const [response] = await once(request, 'response')
  const received = await text(response)
  const status: number = response.statusCode
  const json = v.safeParse(v.pipe(v.string(), v.parseJson()), received)
  return { status, data: json.success ? json.output : received }
}

export async function tcpRequest(
  port: number,
  method: string,
  path: string,
  body?: Record<string, unknown>,
  headers: Record<string, string> = {}
): ReturnType<typeof ask> {
  if (port === 0) throw new Error('The server of this test has no port yet')
  const to = { hostname: '127.0.0.1', port, method, path }
  if (!body) return ask({ ...to, headers })
  const typed = { 'Content-Type': 'application/json', ...headers }
  return ask({ ...to, headers: typed }, JSON.stringify(body))
}

export const socketRequest = (
  socketPath: string,
  method: string,
  path: string,
  headers: Record<string, string> = {}
): ReturnType<typeof ask> => ask({ socketPath, method, path, headers })

// Messages of the WebSocket between the server and the app

/** The server telling of the app's token. */
export const RegisterMessage = v.object({
  type: v.string(),
  token: v.optional(v.nullable(v.string()))
})

/** What a tool gave, or why it failed. */
export const ResponseMessage = v.object({
  type: v.string(),
  id: v.string(),
  ok: v.optional(v.boolean()),
  result: v.optional(v.looseObject({ name: v.optional(v.string()) })),
  error: v.optional(v.string())
})

/** Connects, and with a token signs in as the stdio bridge does, which is not as the app does. */
export async function openWs(url: string, authToken?: string | null): Promise<WebSocket> {
  const socket = new WebSocket(url)
  await once(socket, 'open')
  if (authToken) socket.send(JSON.stringify({ type: 'auth', token: authToken }))
  return socket
}

/** The next message, of any type. */
export async function readWsJSON<T>(
  socket: WebSocket,
  schema: Schema<T>,
  timeoutMs = 1000
): Promise<T> {
  const [message] = await once(socket, 'message', { signal: AbortSignal.timeout(timeoutMs) })
  return parseJSON(String(message), schema)
}

/** The next message that is not the server telling of the app's token. */
export async function readNextResponse<T>(
  socket: WebSocket,
  schema: Schema<T>,
  timeoutMs = 5000
): Promise<T> {
  const deadline = performance.now() + timeoutMs
  let message
  do {
    const left = Math.max(0, deadline - performance.now())
    message = await readWsJSON(socket, v.looseObject({ type: v.string() }), left)
  } while (message.type === 'register')
  return v.parse(schema, message)
}

// An app without a window

/** The document that every call to the mock app runs on. */
export const MOCK_DOCUMENT = { documentId: 'doc-1', documentName: 'Mock document' } as const

/** A call that the server passed on. */
export interface MockBrowserRequest {
  command: string
  args?: unknown
}

export interface MockBrowser {
  ws: WebSocket
  graph: SceneGraph
  /** Every call so far. */
  requests: MockBrowserRequest[]
  /** What a tool gives without being run, by its name: a picture, which nothing draws here. */
  toolResults: Map<string, unknown>
  /** The same for the app's other commands: documents with unsaved changes, say. */
  commandResults: Map<string, unknown>
  close: () => void
}

/** What the app gives for commands that neither the document nor the arguments change. */
const FIXED_RESULTS = new Map<string, unknown>([
  ...['save_file', 'new_document', 'open_file'].map((command) => [command, {}] as const),
  ['close_file', { closed: true }],
  ['activate_document', { activated: true }],
  ['undo', { applied: true, label: 'Agent: mock' }],
  ['redo', { applied: true, label: 'Agent: mock' }],
  ['list_settings', { settings: [{ key: 'appearance.theme', value: 'dark', type: 'choice' }] }]
])

const Arguments = v.optional(v.record(v.string(), v.unknown()), {})
const ToolCall = v.object({ name: v.string(), args: Arguments })
const Request = v.object({
  type: v.literal('request'),
  id: v.string(),
  command: v.string(),
  args: v.optional(v.unknown())
})

async function runTool(graph: SceneGraph, { name, args }: v.InferOutput<typeof ToolCall>) {
  const tool = ALL_TOOLS.find((known) => known.name === name)
  if (!tool) throw new Error(`Unknown tool: ${name}`)
  const [page] = graph.getPages()
  const figma = new FigmaAPI(graph)
  figma.currentPage = figma.wrapNode(page.id)
  const result = await tool.execute(figma, args)
  if (tool.mutates) computeAllLayouts(graph)
  return result
}

function listDocuments(graph: SceneGraph) {
  const pages = graph.getPages().map(({ id, name }) => ({ id, name }))
  const current = { current_page_id: pages[0]?.id ?? '', current_page_name: pages[0]?.name ?? '' }
  const open = { id: MOCK_DOCUMENT.documentId, name: MOCK_DOCUMENT.documentName, active: true }
  return { documents: [{ ...open, unsaved: false, ...current, pages }] }
}

async function runCommand(graph: SceneGraph, command: string, given: unknown): Promise<unknown> {
  if (FIXED_RESULTS.has(command)) return FIXED_RESULTS.get(command)
  const args = v.parse(Arguments, given)
  switch (command) {
    case 'tool':
      return runTool(graph, v.parse(ToolCall, given))
    case 'list_documents':
      return listDocuments(graph)
    case 'get_settings':
    case 'update_settings':
      return { settings: args.settings ?? { appearance: { theme: 'dark' } } }
    default:
      return executeRPCCommand(graph, command, args)
  }
}

/** Where a tool ran, which the app tells with what the tool gave. */
function whereItRan(graph: SceneGraph) {
  const [page] = graph.getPages()
  const place = {
    ...MOCK_DOCUMENT,
    path: '/designs/mock.fig',
    tokensHash: tokensFingerprint(graph)
  }
  return { ...place, pageId: page?.id ?? '', pageName: page?.name ?? '' }
}

/** Connects to a server as the app does, with `graph` as its open document. */
export async function connectMockBrowser(
  port: number,
  graph: SceneGraph,
  authToken = `test-token-${randomHex(8)}`
): Promise<MockBrowser> {
  const ws = await openWs(`ws://127.0.0.1:${port}`)
  const app: MockBrowser = {
    ws,
    graph,
    requests: [],
    toolResults: new Map(),
    commandResults: new Map(),
    close: () => ws.close()
  }

  const run = async ({ command, args }: MockBrowserRequest) => {
    app.requests.push({ command, args })
    const tool = command === 'tool' && v.is(ToolCall, args) ? args.name : ''
    if (app.toolResults.has(tool)) return app.toolResults.get(tool)
    if (app.commandResults.has(command)) return app.commandResults.get(command)
    return runCommand(graph, command, args)
  }
  ws.on('message', async (data) => {
    const message = v.safeParse(v.pipe(v.string(), v.parseJson(), Request), String(data))
    if (!message.success) return
    const { id, ...request } = message.output
    const reply = (outcome: object) => ws.send(JSON.stringify({ type: 'response', id, ...outcome }))
    try {
      const result = await run(request)
      const target = request.command === 'tool' ? whereItRan(graph) : undefined
      reply({ ok: true, result, target })
    } catch (error) {
      reply({ ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  })

  ws.send(JSON.stringify({ type: 'register', token: authToken }))
  try {
    // A call that came before the server knows this app would find none.
    await waitForBrowserRegistration(port)
  } catch (error) {
    ws.close()
    throw error
  }
  return app
}
