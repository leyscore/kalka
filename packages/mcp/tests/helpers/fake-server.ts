import { rm } from 'node:fs/promises'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { createStdioRPCBridge } from '../../src/stdio/bridge'
import type { DiscoveryInfo } from '../../src/transport/discovery'
import { getDiscoveryPath } from '../../src/transport/paths'

interface FakeServerOptions {
  /** The Unix socket to listen on, or a free TCP port without one. */
  socketPath?: string
  /** What calls must show. */
  token: string
  /** Named in every answer, to tell one server from the next. */
  name?: string
  /** How many calls to refuse at first, whatever they show. */
  refusals?: number
}

/** A stand-in for the app's MCP server, reduced to what the stdio bridge asks of it. */
export class FakeServer implements AsyncDisposable {
  calls = 0

  private constructor(
    private readonly http: Server,
    private readonly socketPath?: string
  ) {}

  static async listen({ socketPath, token, name = 'fake', refusals = 0 }: FakeServerOptions) {
    const http = createServer()
    const server = new FakeServer(http, socketPath)
    const reply = (response: ServerResponse, status: number, body: object) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))

    http.on('request', ({ url, headers }, response) => {
      if (url?.startsWith('/health')) return reply(response, 200, { status: 'ok' })
      if (url !== '/rpc') return reply(response, 404, { error: 'not found' })
      const allowed = ++server.calls > refusals && headers.authorization === `Bearer ${token}`
      if (!allowed) return reply(response, 401, { error: 'Unauthorized' })
      return reply(response, 200, { answeredBy: name, call: server.calls })
    })
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject)
      if (socketPath) http.listen(socketPath, resolve)
      else http.listen(0, '127.0.0.1', resolve)
    })
    return server
  }

  get port(): number {
    return this.socketPath ? 0 : (this.http.address() as AddressInfo).port
  }

  /** Stops it as a crash would, along with the connections kept open to it. */
  async stop(): Promise<void> {
    this.http.closeAllConnections()
    await new Promise<void>((resolve) => {
      this.http.close(() => resolve())
    })
    if (this.socketPath) await rm(this.socketPath, { force: true })
  }

  [Symbol.asyncDispose] = () => this.stop()
}

/** Publishes a server in the discovery file, as if this process ran it. */
export async function publishServer(
  server: Pick<DiscoveryInfo, 'socketPath' | 'authToken'> & { httpPort?: number }
): Promise<void> {
  const info = {
    pid: process.pid,
    httpPort: 0,
    authRequired: server.authToken !== null,
    version: '0.1.0-test',
    startedAt: new Date().toISOString(),
    ...server
  }
  await Bun.write(await getDiscoveryPath(), JSON.stringify(info))
}

export async function unpublishServer(): Promise<void> {
  await rm(await getDiscoveryPath(), { force: true })
}

type BridgeOptions = Parameters<typeof createStdioRPCBridge>[0]

/** Starts a stdio bridge, and resolves with it once it has found its server. */
export async function startBridge(options: BridgeOptions = {}) {
  const { promise: ready, resolve } = Promise.withResolvers<true>()
  const bridge = createStdioRPCBridge({ ...options, onReady: () => resolve(true) })
  if (await Promise.race([ready, Bun.sleep(5_000)])) {
    return { ...bridge, [Symbol.dispose]: () => bridge.close() }
  }
  bridge.close()
  throw new Error('The bridge found no server')
}
