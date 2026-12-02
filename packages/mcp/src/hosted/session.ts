/**
 * Runs Core tools on one document for remote agents, with nobody's app open: on the document's
 * SceneGraph, which a server keeps in step with the document's room. No `node:` imports and no
 * file output, so it runs in a Cloudflare Durable Object as well as in Node or Bun.
 */
import type { CallToolResult } from '@modelcontextprotocol/server'
import * as v from 'valibot'

import { FigmaAPI, type ExportImageOptions } from '@kalka/core/figma-api'
import {
  ALL_TOOLS,
  isToolExposed,
  returnsFile,
  toolChangesDocument,
  type ToolDef
} from '@kalka/core/tools'
import type { SceneGraph } from '@kalka/scene-graph'

import { browserReason, DRAWN_TOOLS, hostedRoute } from '#mcp/hosted/routing'

/** Larger results fail with a hint to narrow the request, as the app's MCP server does. */
const MAX_RESULT_BYTES = 900_000

/** Tools a hosted session leaves out: questions need a person at the canvas. */
const UNLISTED = new Set(['ask_user'])

/** Draws layers as an image, as the canvas shows them: PNG or JPEG bytes, or null. */
export type DrawLayers = (
  nodeIds: string[],
  options: ExportImageOptions
) => Promise<Uint8Array | null>

export interface DocumentSessionOptions {
  graph: SceneGraph
  /** Absent: image tools answer that they need the app, as the other browser tools do. */
  draw?: DrawLayers
}

export interface ToolRun {
  result: CallToolResult
  /** Whether the tool may have changed the document, so the host sends the edit to the room. */
  changed: boolean
}

export interface DocumentSession {
  readonly figma: FigmaAPI
  run(name: string, args: Record<string, unknown>, pageId?: string): Promise<ToolRun>
}

/** Core tools a hosted document offers, in the app's MCP order. */
export function hostedTools(): ToolDef[] {
  return ALL_TOOLS.filter(
    (def) => isToolExposed(def, 'mcp') && def.availability === 'default' && !UNLISTED.has(def.name)
  )
}

const encoder = new TextEncoder()

export function textResult(text: string, isError = false): CallToolResult {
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

/** What the agent learns when a tool needs a browser this host does not offer. */
export function needsAppMessage(name: string): string {
  return `${name} ${browserReason(name) ?? 'needs a browser'}, which works while the document is open in Kalka. Open it in Kalka on your computer, or use the other tools here.`
}

/** Said after an edit whose boxes the browser lays out. */
export const REFLOW_NOTE =
  'Done. Layers it moved or resized keep their previous boxes until Kalka lays the document out again, the next time someone opens it, so read sizes back from a screenshot rather than from get_node.'

export function createDocumentSession({ graph, draw }: DocumentSessionOptions): DocumentSession {
  const figma = new FigmaAPI(graph)
  if (draw) figma.exportImage = draw
  const tools = new Map(hostedTools().map((def) => [def.name, def]))

  return {
    figma,
    async run(name, args, pageId) {
      const def = tools.get(name)
      if (!def) return { result: textResult(`Unknown tool "${name}".`, true), changed: false }
      const route = hostedRoute(name)
      if (route === 'browser' && !(draw && DRAWN_TOOLS.has(name))) {
        return { result: textResult(needsAppMessage(name), true), changed: false }
      }
      if (pageId !== undefined && pageId !== figma.currentPageId) {
        const page = figma.getNodeById(pageId)
        const noPage = textResult(`No page "${pageId}" in this document; call list_pages.`, true)
        if (!page) return { result: noPage, changed: false }
        try {
          await figma.setCurrentPageAsync(page)
        } catch {
          return { result: noPage, changed: false }
        }
      }
      const changed = toolChangesDocument(def)
      try {
        const value = await def.execute(figma, args)
        const result = returnsFile(def) ? fileResult(name, value) : jsonResult(name, value)
        if (changed && route === 'reflow' && !result.isError) {
          result.content.push({ type: 'text', text: REFLOW_NOTE })
          result._meta = { 'kalka/layout': 'pending' }
        }
        return { result, changed }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        // A tool that failed half way may still have changed the document.
        return { result: textResult(message, true), changed }
      }
    }
  }
}
