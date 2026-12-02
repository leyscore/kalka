/**
 * The MCP server remote agents reach on a Kalka server while the member's app is not connected:
 * the member's documents, and the Core tools, each run in the document it names by the host's
 * `runTool` (a server runs them in the document's own Durable Object). Stateless Streamable HTTP
 * with JSON responses, on web-standard `Request` and `Response` only.
 */
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  type CallToolResult
} from '@modelcontextprotocol/server'
// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toStandardJsonSchema as toStandardJSONSchema } from '@valibot/to-json-schema'
import * as v from 'valibot'

import { toolChangesDocument, toolInputFor } from '@kalka/core/tools'

import { hostedRoute } from '#mcp/hosted/routing'
import { hostedTools, textResult } from '#mcp/hosted/session'
import { toolAnnotations } from '#mcp/tool/annotations'

export interface HostedDocumentInfo {
  id: string
  name: string
  /** Milliseconds since the epoch. */
  updatedAt?: number
  /** Whether the member may change it. */
  canEdit: boolean
}

export interface HostedMCPOptions {
  /** The documents the member can open, newest first. */
  listDocuments(): Promise<HostedDocumentInfo[]>
  /** Absent: the server offers no `create_document`. */
  createDocument?(name: string): Promise<HostedDocumentInfo>
  runTool(
    documentId: string,
    name: string,
    args: Record<string, unknown>,
    pageId?: string
  ): Promise<CallToolResult>
  name?: string
  version?: string
  instructions?: string
}

export interface HostedMCP {
  /** Answers one MCP Streamable HTTP request. */
  handle(request: Request): Promise<Response>
}

/** The arguments every document tool takes besides its own, as the app's MCP server names them. */
const targetEntries = {
  document_id: v.optional(
    v.pipe(
      v.string(),
      v.description('Kalka document ID from list_documents; optional when there is one document')
    )
  ),
  page_id: v.optional(
    v.pipe(v.string(), v.description('Optional page ID to target within the document'))
  )
}

function json(value: unknown): CallToolResult {
  return textResult(JSON.stringify(value, null, 2))
}

export function createHostedMCP(options: HostedMCPOptions): HostedMCP {
  const pickDocument = async (id: string | undefined): Promise<string | CallToolResult> => {
    if (id) return id
    const documents = await options.listDocuments()
    if (documents.length === 1) return documents[0].id
    if (documents.length === 0) {
      return textResult('There is no document yet. Create one with create_document.', true)
    }
    return textResult(
      'Several documents are available: pass document_id. Call list_documents to see them.',
      true
    )
  }

  const register = (server: McpServer) => {
    server.registerTool(
      'list_documents',
      {
        description: 'List the Kalka documents you can open, with their IDs, newest first.',
        inputSchema: toStandardJSONSchema(v.strictObject({})),
        annotations: toolAnnotations({
          name: 'list_documents',
          effect: 'read',
          capabilities: ['document:read']
        })
      },
      async () => json({ documents: await options.listDocuments() })
    )

    const { createDocument } = options
    if (createDocument) {
      server.registerTool(
        'create_document',
        {
          description:
            'Create a new Kalka document with one empty page, and return its ID for the other tools.',
          inputSchema: toStandardJSONSchema(
            v.strictObject({ name: v.pipe(v.string(), v.minLength(1), v.maxLength(200)) })
          ),
          annotations: toolAnnotations({
            name: 'create_document',
            effect: 'write',
            capabilities: ['document:write']
          })
        },
        async ({ name }: { name: string }) => json({ document: await createDocument(name) })
      )
    }

    for (const def of hostedTools()) {
      server.registerTool(
        def.name,
        {
          description: def.description,
          inputSchema: toStandardJSONSchema(
            v.strictObject({ ...toolInputFor(def, 'mcp').entries, ...targetEntries })
          ),
          annotations: toolAnnotations({
            name: def.name,
            effect: toolChangesDocument(def) ? 'write' : 'read',
            capabilities: [...def.capabilities]
          }),
          _meta: { 'kalka/route': hostedRoute(def.name) }
        },
        async (args: Record<string, unknown>) => {
          const { document_id: documentId, page_id: pageId, ...toolArgs } = args
          const target = await pickDocument(typeof documentId === 'string' ? documentId : undefined)
          if (typeof target !== 'string') return target
          return options.runTool(
            target,
            def.name,
            toolArgs,
            typeof pageId === 'string' ? pageId : undefined
          )
        }
      )
    }
  }

  return {
    async handle(request) {
      const server = new McpServer(
        { name: options.name ?? 'kalka', version: options.version ?? '0.0.0' },
        {
          capabilities: { tools: {} },
          ...(options.instructions ? { instructions: options.instructions } : {})
        }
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
