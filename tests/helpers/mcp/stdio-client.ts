import { Client, type ClientCapabilities } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

export interface StdioClientOptions {
  /** What the client says it can do for the server. */
  capabilities?: ClientCapabilities
  /** Runs before the client connects, for it to answer what the server asks from the start. */
  prepare?: (client: Client) => void
}

/** What the bridge writes once it has reached the server. */
const REACHED = 'Connected to Kalka'
const REACH_TIMEOUT_MS = 10_000

/** This process's environment, with no MCP setting but the discovery file and those given. */
function bridgeEnvironment(settings: Record<string, string | null>): Record<string, string> {
  const { KALKA_MCP_DISCOVERY_PATH = null, ...own } = process.env
  const inherited = Object.entries(own).filter(([name]) => !name.startsWith('KALKA_MCP_'))
  const chosen = Object.entries({ KALKA_MCP_DISCOVERY_PATH, ...settings })
  // Without a socket, on Windows, its variable must be absent: the bridge would try an empty one.
  const given = [...inherited, ...chosen].flatMap(([name, value]) => (value ? [[name, value]] : []))
  return Object.fromEntries(given)
}

/** Starts the stdio bridge and connects a client to it, once the bridge has reached the server. */
export async function createStdioClient(
  socketPath: string,
  authToken: string | null,
  { capabilities = {}, prepare }: StdioClientOptions = {}
) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['packages/mcp/src/stdio.ts'],
    env: bridgeEnvironment({ KALKA_MCP_SOCKET: socketPath, KALKA_MCP_AUTH_TOKEN: authToken }),
    stderr: 'pipe'
  })
  const client = new Client({ name: 'test-stdio-client', version: '0.0.0' }, { capabilities })
  prepare?.(client)

  let written = ''
  const reached = Promise.withResolvers<true>()
  const giveUp = (why: string) => reached.reject(new Error(`${why}. The bridge wrote:\n${written}`))
  transport.stderr?.on('data', (chunk: Buffer) => {
    written += String(chunk)
    if (written.includes(REACHED)) reached.resolve(true)
  })
  transport.stderr?.on('end', () => giveUp('The bridge stopped before it reached the server'))
  const timeout = setTimeout(
    giveUp,
    REACH_TIMEOUT_MS,
    'The bridge did not reach the server in time'
  )

  try {
    await Promise.all([client.connect(transport), reached.promise])
  } catch (error) {
    await Promise.allSettled([client.close(), transport.close()])
    throw error
  } finally {
    clearTimeout(timeout)
  }
  return { client, transport, stderrText: () => written }
}
