import * as v from 'valibot'

import catalog from './offline-catalog.json'
import { APP_OFFLINE_MESSAGE } from './relay'

/**
 * What the server answers an agent while the member's Kalka app is not connected. Discovery
 * (initialize, ping, the tool, prompt and resource lists) comes from a copy of what the app's MCP
 * server lists, so an agent, or a directory that scans the server, sees every tool; a tool call
 * answers as a failed call that asks the member to open Kalka. An app that is connected but cannot
 * reach its own MCP server is answered for in the same way, with what the app says is wrong. `bun run generate:mcp-catalog`
 * refreshes the copy, and a unit test fails when it no longer matches the app.
 */

/** Protocol versions the app's MCP server speaks; an unknown one is answered with the first. */
const PROTOCOL_VERSIONS = ['2025-11-25', '2026-07-28', '2025-06-18', '2025-03-26', '2024-11-05']

const Message = v.looseObject({
  id: v.optional(v.union([v.string(), v.number()])),
  method: v.optional(v.string()),
  params: v.optional(v.looseObject({ protocolVersion: v.optional(v.string()) }))
})
type Message = v.InferOutput<typeof Message>

function resultOf(message: Message, problem: string): unknown {
  switch (message.method) {
    case 'initialize': {
      const asked = message.params?.protocolVersion
      return {
        protocolVersion: asked && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: catalog.capabilities,
        serverInfo: catalog.serverInfo,
        instructions: catalog.instructions
      }
    }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools: catalog.tools }
    case 'prompts/list':
      return { prompts: catalog.prompts }
    case 'resources/list':
      return { resources: catalog.resources }
    case 'resources/templates/list':
      return { resourceTemplates: [] }
    case 'tools/call':
      // A failed call rather than a protocol error: agents show its text to the member.
      return { content: [{ type: 'text', text: problem }], isError: true }
    default:
      return null
  }
}

/** Answers an MCP request body without the app, as JSON-RPC over Streamable HTTP. */
export function offlineAnswer(
  body: string,
  headers: Record<string, string>,
  problem = APP_OFFLINE_MESSAGE
): Response {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson()), body)
  if (!parsed.success) {
    return Response.json(
      { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
      { status: 400, headers }
    )
  }
  const batch = Array.isArray(parsed.output)
  const messages: unknown[] = batch ? parsed.output : [parsed.output]
  let initialized = false
  const answers = messages.flatMap((item) => {
    const message = v.safeParse(Message, item)
    // Notifications and responses from the agent need no answer.
    if (!message.success || message.output.id === undefined || !message.output.method) return []
    const { id, method } = message.output
    if (method === 'initialize') initialized = true
    const result = resultOf(message.output, problem)
    return [
      result === null
        ? { jsonrpc: '2.0', id, error: { code: -32000, message: problem } }
        : { jsonrpc: '2.0', id, result }
    ]
  })
  if (answers.length === 0) return new Response(null, { status: 202, headers })
  // Once the app connects it answers 404 for this ID, and the agent opens a new session there,
  // as MCP clients do for a session the server no longer knows.
  const session: Record<string, string> = initialized
    ? { 'Mcp-Session-Id': crypto.randomUUID() }
    : {}
  return Response.json(batch ? answers : answers[0], { headers: { ...headers, ...session } })
}
