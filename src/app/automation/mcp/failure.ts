import { APP_VERSION } from '@/app/runtime/version'

/** The package people install to run Kalka's MCP server. */
export const MCP_PACKAGE_NAME = '@kalka-design/mcp-http'

/** The package in the version this app works with, as a package manager takes it. */
export const MCP_INSTALL_TARGET = `${MCP_PACKAGE_NAME}@${APP_VERSION}`

/** Why the local MCP server is not there; Settings has a translated text and advice for each. */
export type MCPFailureCode =
  // It could not start.
  | ('not-installed' | 'permission-denied' | 'port-in-use')
  // It started and did not stay, or never got ready.
  | ('exited' | 'timeout')
  // Something is there that does not answer as our server does.
  | ('unreachable' | 'rejected' | 'malformed')
  | 'unknown'

export interface MCPFailure {
  code: MCPFailureCode
  /** What it is known from, such as an HTTP status or what the server printed; not translated. */
  detail?: string
}

const DETAIL_LIMIT = 400

export function mcpFailure(code: MCPFailureCode, detail = ''): MCPFailure {
  const shown = detail.trim().slice(0, DETAIL_LIMIT)
  return { code, ...(shown && { detail: shown }) }
}

/** An error in starting the server that knows which failure it is. */
export class MCPStartupError extends Error {
  override readonly name = 'MCPStartupError'

  readonly failure: MCPFailure

  constructor(message: string, failure: MCPFailure) {
    super(message)
    this.failure = failure
  }
}

/** The failure an error stands for. One of the system's has only its words to go by. */
export function classifySpawnFailure(error: unknown): MCPFailure {
  if (error instanceof MCPStartupError) return error.failure
  const words = error instanceof Error ? error.message : String(error)
  const isRefusal = /permission denied|not allowed|forbidden|acl/i.test(words)
  return mcpFailure(isRefusal ? 'permission-denied' : 'unknown', words)
}

/**
 * Another program holds the server's port, such as a development server left running or another
 * copy of Kalka. The detail is the port, which the advice names.
 */
export const portInUseFailure = (port: number): MCPFailure => mcpFailure('port-in-use', `${port}`)

/** The failure `code` with what the server printed; a taken port is told apart by that. */
export const failureFromStartupOutput = (
  code: MCPFailureCode,
  output: string,
  port: number
): MCPFailure =>
  /address already in use|EADDRINUSE/i.test(output)
    ? portInUseFailure(port)
    : mcpFailure(code, output)
