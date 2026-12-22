export const IS_BROWSER = typeof window !== 'undefined'
export const IS_TAURI = IS_BROWSER && '__TAURI_INTERNALS__' in window

export const AUTOMATION_HTTP_PORT = 7600
/**
 * Request header the app's own ACP and Pi harness chats send to the MCP server, so their sessions
 * show as those agents rather than as an outside MCP client.
 */
export const MCP_AGENT_HEADER = 'x-kalka-agent'
/**
 * Request header, set to `1`, of an app chat whose agent may only look: the MCP server lists it
 * no tool that changes a document, the app or a file.
 */
export const MCP_READ_ONLY_HEADER = 'x-kalka-read-only'
/**
 * Request header the app sends with each request it relays from a remote agent (one that reaches
 * Kalka through a Kalka server), so the MCP server lists that session the tools meant for it.
 */
export const MCP_REMOTE_HEADER = 'x-kalka-remote'
