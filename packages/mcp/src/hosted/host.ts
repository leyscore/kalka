/**
 * An MCP server for one hosted document that runs without anyone's app: Core tools run on the
 * document's SceneGraph, and tools that need a browser go to an editor page when the host has one.
 *
 * It uses web-standard `Request` and `Response` only, with no `node:` imports and no file output,
 * so it runs in a Cloudflare Worker or Durable Object as well as in Node or Bun.
 */
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  type CallToolResult
} from '@modelcontextprotocol/server'
// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toStandardJsonSchema as toStandardJSONSchema } from '@valibot/to-json-schema'
import * as v from 'valibot'

import { FigmaAPI } from '@kalka/core/figma-api'
import {
  ALL_TOOLS,
  isToolExposed,
  returnsFile,
  toolChangesDocument,
  toolInputFor,
  type ToolDef
} from '@kalka/core/tools'
import type { SceneGraph } from '@kalka/scene-graph'

import type { HostedDocument } from '#mcp/hosted/document'
import { browserReason, hostedRoute, type HostedRoute } from '#mcp/hosted/routing'
import { toolAnnotations } from '#mcp/tool/annotations'

/** Larger results fail with a hint to narrow the request, as the app's MCP server does. */
const MAX_RESULT_BYTES = 900_000

/** Tools a hosted session leaves out: questions need a person at the canvas. */
const UNLISTED = new Set(['ask_user'])

/** A browser page with the document open in the editor, where `browser` tools run. */
export interface HostedBrowser {
  run(tool: string, args: Record<string, unknown>): Promise<unknown>
}

export interface HostedMCPOptions {
  document: HostedDocument
  /** Absent: `browser` tools answer that they need a page. */
  browser?: HostedBrowser
  name?: string
  version?: string
}

export interface HostedMCP {
  /** Answers one MCP Streamable HTTP request (stateless: JSON responses, no session). */
  handle(request: Request): Promise<Response>
}

interface OpenDocument {
  graph: SceneGraph
  figma: FigmaAPI
}

const encoder = new TextEncoder()

function textResult(text: string, isError = false): CallToolResult {
  return { content: [{ type: 'text', text }], ...(isError ? { isError } : {}) }
}

function jsonResult(name: string, value: unknown): CallToolResult {
  const text = JSON.stringify(value ?? null, null, 2)
  const bytes = encoder.encode(text).length
  if (bytes > MAX_RESULT_BYTES) {
    return textResult(
      `Result from "${name}" is too large (${Math.round(bytes / 1024)}KB). Narrow the request with depth, root_id, get_node, or find_nodes.`,
      true
    )
  }
  const failed = typeof value === 'object' && value !== null && 'error' in value
  return textResult(text, failed)
}

/** A file a tool returns, as `ToolOutput` 'file' describes it. */
const FileValue = v.object({ mimeType: v.string(), base64: v.string() })

function fileResult(name: string, value: unknown): CallToolResult {
  if (!v.is(FileValue, value)) return jsonResult(name, value)
  if (value.mimeType.startsWith('image/')) {
    return { content: [{ type: 'image', data: value.base64, mimeType: value.mimeType }] }
  }
  return {
    content: [
      {
        type: 'resource',
        resource: { uri: `kalka://exports/${name}`, mimeType: value.mimeType, blob: value.base64 }
      }
    ]
  }
}

/** What the agent learns when a tool needs the browser this host does not have. */
export function needsBrowserMessage(name: string): string {
  return `${name} ${browserReason(name) ?? 'needs a browser'}, so it runs in an editor page, and this server opens none. Open the document in Kalka, or call it again once the server runs editor pages.`
}

/** Said after an edit whose boxes the browser lays out. */
export const REFLOW_NOTE =
  'Done. The layers it moved or resized keep their old boxes until a browser lays the document out (an open Kalka tab, or the server’s editor page), so do not read sizes back right away.'

export function hostedTools(): ToolDef[] {
  return ALL_TOOLS.filter(
    (def) => isToolExposed(def, 'mcp') && def.availability === 'default' && !UNLISTED.has(def.name)
  )
}

export function createHostedMCP(options: HostedMCPOptions): HostedMCP {
  let opened: Promise<OpenDocument> | null = null
  // Tools run one at a time on the document, as edits in one editor do.
  let queue: Promise<unknown> = Promise.resolve()

  const open = () => {
    opened ??= options.document.load().then((graph) => ({ graph, figma: new FigmaAPI(graph) }))
    opened.catch(() => {
      opened = null
    })
    return opened
  }

  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task)
    queue = run.catch(() => undefined)
    return run
  }

  const runOnGraph = (def: ToolDef, route: HostedRoute, args: Record<string, unknown>) =>
    serial(async () => {
      const { graph, figma } = await open()
      const value = await def.execute(figma, args)
      const changed = toolChangesDocument(def)
      if (changed) await options.document.commit(graph)
      const result = jsonResult(def.name, value)
      if (changed && route === 'reflow' && !result.isError) {
        result.content.push({ type: 'text', text: REFLOW_NOTE })
        result._meta = { 'kalka/layout': 'pending' }
      }
      return result
    })

  const register = (server: McpServer) => {
    for (const def of hostedTools()) {
      const route = hostedRoute(def.name)
      server.registerTool(
        def.name,
        {
          description: def.description,
          inputSchema: toStandardJSONSchema(toolInputFor(def, 'mcp')),
          annotations: toolAnnotations({
            name: def.name,
            effect: toolChangesDocument(def) ? 'write' : 'read',
            capabilities: [...def.capabilities]
          }),
          _meta: { 'kalka/route': route }
        },
        async (args: Record<string, unknown>) => {
          try {
            if (route !== 'browser') return await runOnGraph(def, route, args)
            if (!options.browser) return textResult(needsBrowserMessage(def.name), true)
            const value = await options.browser.run(def.name, args)
            return returnsFile(def) ? fileResult(def.name, value) : jsonResult(def.name, value)
          } catch (error) {
            return textResult(error instanceof Error ? error.message : String(error), true)
          }
        }
      )
    }
  }

  return {
    async handle(request) {
      const server = new McpServer(
        { name: options.name ?? 'kalka-hosted', version: options.version ?? '0.0.0' },
        { capabilities: { tools: {} } }
      )
      register(server)
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true
      })
      await server.connect(transport)
      return transport.handleRequest(request)
    }
  }
}
