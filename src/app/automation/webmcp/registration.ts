// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toJsonSchema as toJSONSchema } from '@valibot/to-json-schema'
import type { WebMCP } from 'webmcp-types'

import { parseToolArgs, toolInputFor, type ToolDef } from '@kalka/core/tools'

import { getWebMCPTools, type WebMCPMode } from './policy'

const LARGEST_RESULT = 256 * 1024

/** The browser's registry of tools, as much of it as Kalka uses. */
export type WebMCPHost = Pick<WebMCP.ModelContext, 'registerTool'>

/** The document a call works on, taken as the call comes in. */
export interface WebMCPExecutionTarget {
  execute: (def: ToolDef, args: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>
}

type FindTarget = () => WebMCPExecutionTarget

/** A result as text. An edit is made by then, so one too long to send only says that it was. */
function resultText(def: ToolDef, result: unknown): string {
  const text = JSON.stringify(result ?? null)
  if (new TextEncoder().encode(text).length <= LARGEST_RESULT) return text
  if (!def.mutates) {
    throw new Error('Result too large. Narrow the query or reduce its depth/limit.')
  }
  const message = 'Edit committed. Result exceeds the size limit; inspect a smaller selection.'
  return JSON.stringify({ ok: true, resultOmitted: true, message })
}

/** One of Kalka's tools as the browser's agent sees it, until `lifetime` ends. */
function browserTool(
  def: ToolDef,
  getTarget: FindTarget,
  lifetime: AbortSignal
): WebMCP.ModelContextTool {
  const input = toolInputFor(def, 'webmcp')
  return {
    name: def.name,
    description: `${def.description} Targets the active Kalka document.`,
    annotations: { untrustedContentHint: true, readOnlyHint: !def.mutates },
    inputSchema: toJSONSchema(input, { typeMode: 'input' }),
    // The first browsers with WebMCP call without options.
    async execute(given, options?: WebMCP.ToolExecuteCallbackOptions) {
      const signal = AbortSignal.any([lifetime, options?.signal ?? []].flat())
      signal.throwIfAborted()
      const args = parseToolArgs(def.name, input, given)
      const result = await getTarget().execute(def, args, signal)
      // An edit stays made when the call is cancelled after it, so its result still goes back.
      if (!def.mutates) signal.throwIfAborted()
      return resultText(def, result)
    }
  }
}

/** Offers the tools `mode` allows to the browser's agent until `dispose`. */
export function registerWebMCPTools(
  host: WebMCPHost | undefined,
  getTarget: FindTarget,
  mode: WebMCPMode
) {
  const lifetime = new AbortController()
  const { signal } = lifetime
  const registerAll = async () => {
    for (const def of host ? getWebMCPTools(mode) : []) {
      if (signal.aborted) return
      await host?.registerTool(browserTool(def, getTarget, signal), { signal })
    }
  }
  const ready = registerAll().catch((error: unknown) => {
    // Being disposed of halfway is no failure; anything else takes back what was registered.
    if (signal.aborted) return
    lifetime.abort()
    throw error
  })
  return { ready, dispose: () => lifetime.abort() }
}
