import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

import { answerServerRequests, clientCapabilities, type ClientAnswers } from './interaction'
import { ConnectedClient } from './running-server'

/** What the bridge writes on stderr when it has reached the server. */
const FOUND_SERVER = 'Connected to Kalka'

interface StdioClientOptions {
  /** The socket the bridge is told to use; without one it goes by the discovery file. */
  socketPath?: string | null
  /** The token the bridge is told to show. */
  authToken?: string | null
  /** Which tools the bridge lists: every one, unless a test asks for the short list. */
  toolList?: 'short' | 'full'
  /** What the client can do for the server, and how it answers when asked. */
  answers?: ClientAnswers
}

/** This process's environment, with no Kalka setting but where the tests keep the discovery file. */
function bridgeEnvironment({
  socketPath,
  authToken,
  toolList = 'full'
}: StdioClientOptions): Record<string, string> {
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('KALKA_MCP_'))
  const settings = {
    KALKA_MCP_DISCOVERY_PATH: process.env.KALKA_MCP_DISCOVERY_PATH,
    KALKA_MCP_SOCKET: socketPath,
    KALKA_MCP_AUTH_TOKEN: authToken,
    KALKA_MCP_TOOL_LIST: toolList
  }
  return Object.fromEntries(
    // An empty value is not the same as none: the bridge would try to open that socket.
    [...inherited, ...Object.entries(settings)].flatMap(([name, value]) =>
      value ? [[name, value]] : []
    )
  )
}

/** An MCP client that talks to a stdio bridge run as a program of its own, as an editor does. */
export class StdioClient extends ConnectedClient<StdioClientTransport> implements AsyncDisposable {
  #log = ''
  #written = Promise.withResolvers<true>()

  constructor(...connection: ConstructorParameters<typeof ConnectedClient<StdioClientTransport>>) {
    super(...connection)
    this.transport.stderr?.on('data', (chunk: Buffer) => {
      this.#log += chunk.toString()
      this.#written.resolve(true)
      this.#written = Promise.withResolvers()
    })
  }

  /** All that the bridge has written on stderr. */
  get log(): string {
    return this.#log
  }

  /** Waits until the bridge says that it reached the server, not that a document is open there. */
  async foundServer(): Promise<this> {
    const deadline = Bun.sleep(10_000).then(() => 'late' as const)
    while (!this.#log.includes(FOUND_SERVER)) {
      if ((await Promise.race([this.#written.promise, deadline])) === 'late') {
        throw new Error(`The bridge did not find its server: ${this.#log}`)
      }
    }
    return this
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.sdk.close().catch(() => undefined)
    await this.transport.close().catch(() => undefined)
  }
}

export async function startStdioClient(options: StdioClientOptions = {}): Promise<StdioClient> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['packages/mcp/src/stdio.ts'],
    env: bridgeEnvironment(options),
    stderr: 'pipe'
  })
  const { answers = {} } = options
  const sdk = new Client(
    { name: 'test-stdio-client', version: '0.0.0' },
    { capabilities: clientCapabilities(answers) }
  )
  const client = new StdioClient(sdk, transport, answerServerRequests(sdk, answers))
  await sdk.connect(transport)
  return client
}
