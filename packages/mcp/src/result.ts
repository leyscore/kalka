import { Buffer } from 'node:buffer'

import { errorMessage } from '#mcp/json'

export type MCPContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'resource_link'; uri: string; name: string; mimeType: string; description?: string }
  | { type: 'resource'; resource: { uri: string; mimeType: string; blob: string } }

export type MCPResult = {
  content: MCPContent[]
  isError?: boolean
  _meta?: Record<string, unknown>
}

/** Larger answers fail with a hint instead of filling the client's context. */
export const MAX_RESULT_BYTES = 900_000

const kilobytes = (bytes: number) => `${Math.round(bytes / 1024)}KB`

export function resultTooLargeMessage(kind: string, bytes: number, hint: string): string {
  return `${kind} is too large (${kilobytes(bytes)}, limit ${kilobytes(MAX_RESULT_BYTES)}). ${hint}`
}

export function ok(data: unknown, toolName?: string): MCPResult {
  const text = JSON.stringify(data, null, 2)
  const bytes = Buffer.byteLength(text)
  if (bytes <= MAX_RESULT_BYTES) return { content: [{ type: 'text', text }] }
  const what = toolName ? `Result from "${toolName}"` : 'Result'
  const hint = 'Narrow the request with depth/root_id/node_types, get_node, or find_nodes.'
  return fail(new Error(resultTooLargeMessage(what, bytes, hint)))
}

export function fail(thrown: unknown): MCPResult {
  const text = JSON.stringify({ error: errorMessage(thrown) })
  return { content: [{ type: 'text', text }], isError: true }
}
