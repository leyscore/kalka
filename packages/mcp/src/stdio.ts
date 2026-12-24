#!/usr/bin/env node
import { randomUUID } from 'node:crypto'

import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { isEqual } from 'es-toolkit'

import { authTokenFromEnv } from '#mcp/auth'
import { answerFlags, orQuit, quit } from '#mcp/command-line'
import { errorMessage } from '#mcp/json'
import { resolveMCPRoot } from '#mcp/root'
import { MCP_VERSION, registerTools, type ToolRegistration } from '#mcp/server'
import { createServerIdentity } from '#mcp/server/identity'
import { createStdioRPCBridge } from '#mcp/stdio/bridge'
import { stdioToolPolicy } from '#mcp/stdio/policy'
import { parseToolList } from '#mcp/tool/short-list'
import { readDiscoveryFile } from '#mcp/transport/discovery'

answerFlags(`kalka-mcp

Start the Kalka MCP stdio bridge.

Connects to the MCP server via Unix domain socket on macOS/Linux (with TCP fallback)
or via TCP on Windows. The MCP server is started by the Kalka desktop app; this bridge
only forwards stdio JSON-RPC to it. While Kalka is closed, the bridge still lists its
tools and answers each call with a message asking the user to open Kalka; calls go
through as soon as the app is running.

Options:
  --help, -h                 Show this help message
  --version                  Print the version

Environment variables:
  KALKA_MCP_SOCKET           Override socket path (auto-discovered from discovery file when unset)
  KALKA_MCP_AUTH_TOKEN       Bearer token for RPC auth
  KALKA_MCP_ROOT             Allowed directory for file-scoped tools
                             (default: home directory on Windows, cwd elsewhere)
  KALKA_MCP_EVAL             Set to 1 to enable eval
  KALKA_MCP_DISABLED_TOOLS   Comma-separated tool names to omit; defaults to the app setting
  KALKA_MCP_SCOPE            "selection" to read only the selected layers; defaults to the app
                             setting
  KALKA_MCP_TOOL_LIST        "full" to list every tool instead of the ones a design needs
`)

// Standard output belongs to the protocol, so everything else is said on standard error.
const say = (message: string) => process.stderr.write(`${message}\n`)
const announceServer = (what: string) => () =>
  say(`${what} to Kalka MCP server; document availability is checked per tool call`)

process.on('uncaughtException', (error) => quit(`Fatal: ${errorMessage(error)}`))
process.on('unhandledRejection', (reason) =>
  quit(`Fatal: unhandled rejection — ${errorMessage(reason)}`)
)

const discovery = await readDiscoveryFile()
const toolList = orQuit(() => parseToolList(process.env.KALKA_MCP_TOOL_LIST))
let policy = orQuit(() => stdioToolPolicy(discovery))
let tools: ToolRegistration | null = null

const { sendRPC } = createStdioRPCBridge({
  // KALKA_MCP_SOCKET is not passed on: the server writes the socket it took to the discovery file,
  // and the bridge must be free to follow a server that comes back elsewhere.
  authToken: orQuit(() => authTokenFromEnv()),
  onReady: announceServer('Connected'),
  onReconnect: announceServer('Reconnected'),
  // Started while Kalka was closed, the bridge lists every tool; the user's settings come with the app.
  onDiscovery(info) {
    const current = stdioToolPolicy(info)
    if (isEqual(current, policy)) return
    policy = current
    tools?.applyPolicy(policy)
  }
})

const server = new McpServer(...createServerIdentity(MCP_VERSION, toolList))
tools = registerTools(server, {
  policy,
  toolList,
  mcpRoot: resolveMCPRoot(process.env.KALKA_MCP_ROOT),
  sendRPC,
  // The process has one client, which the app shows as one agent.
  agentSession: { id: randomUUID(), kind: 'mcp' }
})
server
  .connect(new StdioServerTransport())
  .catch((error) => quit(`Fatal: MCP connect failed — ${errorMessage(error)}`))
