#!/usr/bin/env node
import { authTokenFromEnv } from '#mcp/auth'
import { answerFlags, orQuit, wholeNumberFromEnv } from '#mcp/command-line'
import { startServer } from '#mcp/http'
import { resolveMCPRoot } from '#mcp/root'
import { readToolPolicyFromEnv } from '#mcp/tool/policy'
import { parseToolList } from '#mcp/tool/short-list'
import { resolveCORSOrigins } from '#mcp/transport/origins'

const LONGEST_TIMEOUT_MS = 2_147_483_647

answerFlags(`kalka-mcp-http

Start the Kalka MCP server.

On macOS/Linux, the server listens on a Unix domain socket by default
with optional TCP for browser clients. On Windows, only TCP is available.

Options:
  --help, -h                 Show this help message
  --version                  Print the version

Environment variables:
  PORT                       TCP port (default: 7600, set to 0 to disable TCP)
  KALKA_MCP_SOCKET           Override Unix socket path (recorded in the discovery file)
  KALKA_MCP_DISCOVERY_PATH   Override discovery file (mcp.json) location; defaults to the
                             platform path. Parent dir created 0o700. Mainly for test isolation.
  KALKA_MCP_TCP              Deprecated — TCP is controlled by PORT (>0 = on, 0 = off)
  KALKA_MCP_AUTH_TOKEN       Bearer token for MCP and RPC auth
  KALKA_MCP_ROOT             Allowed directory for file-scoped tools (default: home directory
                             on Windows, current working directory elsewhere)
  KALKA_MCP_EVAL             Set to 1 to enable eval
  KALKA_MCP_DISABLED_TOOLS   Comma-separated tool names to omit
  KALKA_MCP_SCOPE            "selection" to let clients read only the selected layers
                             (default: "document")
  KALKA_MCP_TOOL_LIST        "full" to list every tool instead of the ones a design needs
  KALKA_MCP_CORS_ORIGIN      Exact origins allowed to call the server, comma-separated.
                             Defaults to the desktop app origin, since the app
                             webview is the only view that calls this server.
                             Requests with any other Origin, and with a Host that
                             is not a loopback name, are refused with 403.
  KALKA_MCP_APP_TIMEOUT_MS   If set, close the server and remove its discovery
                             file after no app is attached for this many ms. The
                             grace period starts at startup and after disconnects.
                             Unset/0 disables it (default) — do not set this for
                             manual/CLI use, since nothing may ever register.
`)

const options = orQuit(() => {
  const port = wholeNumberFromEnv('PORT', 65_535)
  const { allowEval, disabledTools, scope } = readToolPolicyFromEnv()
  return {
    httpPort: port,
    withTcp: port !== 0,
    socketPath: process.env.KALKA_MCP_SOCKET?.trim() || null,
    enableEval: allowEval,
    disabledTools,
    scope,
    toolList: parseToolList(process.env.KALKA_MCP_TOOL_LIST),
    mcpRoot: resolveMCPRoot(process.env.KALKA_MCP_ROOT),
    authToken: authTokenFromEnv(),
    corsOrigin: resolveCORSOrigins(process.env.KALKA_MCP_CORS_ORIGIN),
    appAttachTimeoutMs: wholeNumberFromEnv('KALKA_MCP_APP_TIMEOUT_MS', LONGEST_TIMEOUT_MS)
  }
})
const { socketPath, httpPort, close } = await startServer(options)

// The app waits for the marker it made up, to know that the server it started is ready.
const readyMarker = process.env.KALKA_MCP_READY_MARKER ?? ''
if (/^kalka-ready:[a-f0-9-]{36}$/.test(readyMarker)) process.stderr.write(`${readyMarker}\n`)

process.stderr.write('Kalka MCP server\n')
if (socketPath) process.stderr.write(`  Socket: ${socketPath}\n`)
if (httpPort) process.stderr.write(`  HTTP:   http://127.0.0.1:${httpPort}\n`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    process.stderr.write('\nShutting down MCP server...\n')
    close()
      .then(() => process.exit(0))
      .catch(() => process.exit(1))
  })
}
