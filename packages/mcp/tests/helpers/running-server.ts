import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import * as v from 'valibot'
import type { WebSocket } from 'ws'

import { SceneGraph } from '@kalka/scene-graph'

import { startServer, type ServerHandle, type ServerOptions } from '../../src/server'
import type { DiscoveryInfo } from '../../src/transport/discovery'
import { parseDiscoveryInfo } from '../../src/transport/discovery'
import { getDiscoveryPath } from '../../src/transport/paths'
import { HealthResponseSchema, testSocketPath, type HealthResponse } from './http'
import {
  answerServerRequests,
  clientCapabilities,
  type ClientAnswers,
  type ClientRequests
} from './interaction'
import { MockBrowser } from './mock-browser'
import { nextMessage, openSocket, RegisterMessage, ResponseMessage } from './socket'

/** The token of a server started by {@link runServer}, unless its options say otherwise. */
export const SERVER_TOKEN = 'running-server-token'

/** A request to the server; `token: null` sends it without credentials. */
interface ServerRequest extends Omit<RequestInit, 'headers'> {
  token?: string | null
  headers?: Record<string, string>
}

export interface ClientSetup {
  name?: string
  headers?: Record<string, string>
  /** What the client can do for the server, and how it answers when asked. */
  answers?: ClientAnswers
  protocolVersions?: string[]
}

const JSON_BODY = { 'content-type': 'application/json' }
const MCP_BODY = { ...JSON_BODY, accept: 'application/json, text/event-stream' }

/** The message an MCP client opens a session with. */
const greeting = (client: string) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: client, version: '0.0.0' }
  }
})

/** An MCP client of a test server, with its answers already read. */
export class ConnectedClient<Transport = StreamableHTTPClientTransport> {
  constructor(
    readonly sdk: Client,
    readonly transport: Transport,
    /** What the server has asked this client. */
    readonly asked: ClientRequests
  ) {}

  async toolNames(): Promise<string[]> {
    return [...(await this.tools()).keys()]
  }

  async tools() {
    const { tools } = await this.sdk.listTools()
    return new Map(tools.map((tool) => [tool.name, tool]))
  }

  /** Runs a tool, and returns whether it failed and the text it answered with. */
  async call(name: string, args: Record<string, unknown> = {}) {
    const { content, isError } = await this.sdk.callTool({ name, arguments: args })
    const text = content.find((part) => part.type === 'text')?.text ?? ''
    return { failed: isError === true, text }
  }

  /** Runs a tool that must work, and returns the JSON it answered with. */
  async ask<T>(
    schema: v.GenericSchema<unknown, T>,
    name: string,
    args?: Record<string, unknown>
  ): Promise<T> {
    const { failed, text } = await this.call(name, args)
    if (failed) throw new Error(`${name} failed: ${text}`)
    return v.parse(v.pipe(v.string(), v.parseJson(), schema), text)
  }
}

/** A stdio bridge's socket to the server, past the greeting every socket gets. */
export class BridgeSocket {
  constructor(
    readonly ws: WebSocket,
    readonly greeting: { type: string; token?: string | null }
  ) {}

  /** Asks the app to run a tool, and resolves with the response relayed for it. */
  runTool(id: string, name: string) {
    const answer = nextMessage(this.ws, ResponseMessage, { within: 15_000, skip: 'register' })
    this.ws.send(JSON.stringify({ type: 'request', id, command: 'tool', args: { name, args: {} } }))
    return answer
  }

  nextGreeting() {
    return nextMessage(this.ws, RegisterMessage, { within: 3_000 })
  }
}

/** A server under test with everything connected to it, all closed when the test's scope ends. */
export class RunningServer implements AsyncDisposable {
  readonly #connections: Array<() => unknown> = []

  constructor(
    readonly handle: ServerHandle,
    readonly token: string | null
  ) {}

  get origin(): string {
    return `http://127.0.0.1:${this.handle.httpPort}`
  }

  get socketURL(): string {
    return this.origin.replace('http', 'ws')
  }

  request(path: string, { token = this.token, headers, ...init }: ServerRequest = {}) {
    const credentials: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {}
    return fetch(this.origin + path, { ...init, headers: { ...credentials, ...headers } })
  }

  /** What the server reports; `query` as in `?tools=0`. */
  async health(request?: ServerRequest, query = ''): Promise<HealthResponse> {
    const response = await this.request(`/health${query}`, request)
    return v.parse(HealthResponseSchema, await response.json())
  }

  /** Asks, as a page of `origin` would, whether it may call the server with credentials. */
  preflight(path: string, origin: string, method = 'GET') {
    return this.request(path, {
      method: 'OPTIONS',
      token: null,
      headers: {
        origin,
        'access-control-request-method': method,
        'access-control-request-headers': 'authorization, content-type'
      }
    })
  }

  /** Opens an MCP session without the SDK, for tests of the HTTP exchange itself. */
  openSession(request: ServerRequest = {}) {
    return this.request('/mcp', {
      ...request,
      method: 'POST',
      headers: { ...MCP_BODY, ...request.headers },
      body: JSON.stringify(greeting('raw-client'))
    })
  }

  rpc(command: string, args: object, request: ServerRequest = {}) {
    return this.request('/rpc', {
      ...request,
      method: 'POST',
      headers: { ...JSON_BODY, ...request.headers },
      body: JSON.stringify({ command, args })
    })
  }

  /** Attaches an app that runs calls on `graph`, and waits until the server counts on it. */
  async app(graph = new SceneGraph()): Promise<MockBrowser> {
    const app = await MockBrowser.connect(this.socketURL, graph, this.token ?? 'app-token')
    this.#connections.push(app.close)
    await this.until('ok')
    return app
  }

  async client(setup: ClientSetup = {}): Promise<ConnectedClient> {
    const { name = 'test-client', headers = {}, answers = {}, protocolVersions } = setup
    const sdk = new Client(
      { name, version: '0.0.0' },
      { capabilities: clientCapabilities(answers), supportedProtocolVersions: protocolVersions }
    )
    const asked = answerServerRequests(sdk, answers)
    const credentials: Record<string, string> = this.token
      ? { Authorization: `Bearer ${this.token}` }
      : {}
    const transport = new StreamableHTTPClientTransport(new URL(`${this.origin}/mcp`), {
      requestInit: { headers: { ...credentials, ...headers } }
    })
    this.#connections.push(() => sdk.close())
    await sdk.connect(transport)
    return new ConnectedClient(sdk, transport, asked)
  }

  async bridge(): Promise<BridgeSocket> {
    const ws = await openSocket(this.socketURL, this.token)
    this.#connections.push(() => ws.close())
    return new BridgeSocket(ws, await nextMessage(ws, RegisterMessage))
  }

  /** Waits until the server reports `status`, such as after an app has left. */
  async until(status: HealthResponse['status']): Promise<void> {
    await expectSoon(async () => (await this.health()).status === status, `status ${status}`)
  }

  async [Symbol.asyncDispose](): Promise<void> {
    for (const disconnect of this.#connections.toReversed()) {
      await Promise.resolve(disconnect()).catch(() => undefined)
    }
    await this.handle.close()
  }
}

/**
 * Starts a server on a free port and a socket of its own, which shares no folder and expects
 * {@link SERVER_TOKEN}. Hold it with `await using`.
 */
export async function runServer(options: ServerOptions = {}): Promise<RunningServer> {
  const settings: ServerOptions = {
    httpPort: 0,
    withTcp: true,
    socketPath: testSocketPath(),
    authToken: SERVER_TOKEN,
    enableEval: false,
    mcpRoot: null,
    ...options
  }
  return new RunningServer(await startServer(settings), settings.authToken ?? null)
}

/** Polls until `check` holds, and fails naming `what` when it has not after two seconds. */
export async function expectSoon(
  check: () => boolean | Promise<boolean>,
  what: string
): Promise<void> {
  const deadline = Date.now() + 2_000
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`)
    await Bun.sleep(10)
  }
}

/** What the discovery file tells clients, or `null` without a readable one. */
export async function publishedServer(): Promise<DiscoveryInfo | null> {
  const file = Bun.file(await getDiscoveryPath())
  return (await file.exists()) ? parseDiscoveryInfo(await file.text()) : null
}
