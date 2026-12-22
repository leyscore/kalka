/** Hands Kalka's tools to the Vercel AI SDK, bound to whichever document the caller works on. */

// eslint-disable-next-line kalka/no-mixed-case-acronym-identifiers -- Upstream export spelling.
import { toStandardJsonSchema as toStandardJSONSchema } from '@valibot/to-json-schema'
import type { JSONValue, ToolResultPart, ToolSet, tool as createTool } from 'ai'

import type { FigmaAPI } from '#core/figma-api'
import { messageOf } from '#core/tools/layers'
import { isToolExposed, toolInputFor, type ToolDef } from '#core/tools/schema'

type ToolArgs = Record<string, unknown>
type ToolCall = { toolCallId: string }
type ModelOutput = ToolResultPart['output']

/** One finished call, for diagnostics. */
export interface ToolLogEntry {
  tool: string
  args: ToolArgs
  result: unknown
  error?: string
  /** What the tool threw; the model only gets `error`. */
  cause?: unknown
  timestamp: number
  durationMs: number
  mutates: boolean
}

export interface StepBudget {
  current: number
  max: number
}

export interface AIAdapterOptions {
  getFigma: () => FigmaAPI
  onBeforeExecute?: (def: ToolDef) => void
  /** Runs the tool in place of `def.execute`. */
  executeTool?: (def: ToolDef, figma: FigmaAPI, args: ToolArgs, call: ToolCall) => Promise<unknown>
  onAfterExecute?: (def: ToolDef) => Promise<void> | void
  /** Gets the layers that a tool says it changed. */
  onFlashNodes?: (nodeIds: string[]) => void
  onToolLog?: (entry: ToolLogEntry) => void
  getStepBudget?: () => StepBudget
}

export function toolsToAI(
  tools: ToolDef[],
  options: AIAdapterOptions,
  { tool }: { tool: typeof createTool }
): ToolSet {
  const offered = tools.filter((def) => isToolExposed(def, 'ai'))
  return Object.fromEntries(
    offered.map((def) => {
      const definition = {
        description: def.description,
        inputSchema: toStandardJSONSchema(toolInputFor(def, 'ai')),
        execute: (args: ToolArgs, call: ToolCall) => runForModel(def, options, args, call),
        toModelOutput: ({ output }: { output: unknown }) => modelOutput(output)
      }
      return [def.name, tool(definition as never)]
    })
  )
}

/** Runs one call. A tool that throws gives the model an `{ error }` it can recover from. */
async function runForModel(
  def: ToolDef,
  options: AIAdapterOptions,
  args: ToolArgs,
  { toolCallId }: ToolCall
): Promise<unknown> {
  const timestamp = Date.now()
  const figma = options.getFigma()
  const log = (outcome: Pick<ToolLogEntry, 'result' | 'error' | 'cause'>) =>
    options.onToolLog?.({
      tool: def.name,
      args,
      ...outcome,
      timestamp,
      durationMs: Date.now() - timestamp,
      mutates: Boolean(def.mutates)
    })

  options.onBeforeExecute?.(def)
  try {
    const result = options.executeTool
      ? await options.executeTool(def, figma, args, { toolCallId })
      : await def.execute(figma, args)
    const changed = def.mutates ? layersReported(result) : []
    if (changed.length > 0) options.onFlashNodes?.(changed)
    log({ result, error: errorReported(result), cause: undefined })
    return options.getStepBudget ? withStepWarning(result, options.getStepBudget()) : result
  } catch (cause) {
    const error = messageOf(cause)
    log({ result: null, error, cause })
    return { error }
  } finally {
    await options.onAfterExecute?.(def)
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Most tools return `{ error }` for a failure the caller can act on. */
function errorReported(result: unknown): string | undefined {
  return isObject(result) && typeof result.error === 'string' ? result.error : undefined
}

/** The layers a result names: its own `id`, then those of `selection` and `results`. */
function layersReported(result: unknown): string[] {
  if (!isObject(result) || typeof result.deleted === 'string') return []
  const named = [result, result.selection, result.results].flat()
  return named.flatMap((entry) =>
    isObject(entry) && typeof entry.id === 'string' ? [entry.id] : []
  )
}

const FEW_STEPS = 5

/** Tells the model to wrap up once it has few steps left. */
function withStepWarning(result: unknown, { current, max }: StepBudget): unknown {
  const remaining = max - current
  if (remaining > FEW_STEPS) return result
  const _warning = `⚠ ${remaining} steps remaining out of ${max}. Wrap up: finish critical fixes, skip polish. User can send "continue" for more steps.`
  return isObject(result) && !Array.isArray(result) ? { ...result, _warning } : { result, _warning }
}

type Picture = { base64: string; mimeType: string }

function isPicture(value: unknown): value is Picture & Record<string, unknown> {
  return (
    isObject(value) &&
    typeof value.base64 === 'string' &&
    typeof value.mimeType === 'string' &&
    value.mimeType.startsWith('image/')
  )
}

/**
 * Pictures reach the model as files, with the rest of the result as text before them. The return
 * type is the SDK's own: a shape it does not know fails the validation of the next prompt.
 */
function modelOutput(output: unknown): ModelOutput {
  if (!isPicture(output)) return { type: 'json', value: output as JSONValue }

  const { base64, mimeType, images, ...details } = output
  const others = Array.isArray(images) ? images.filter(isPicture) : []
  const files = [{ base64, mimeType }, ...others].map((picture) => ({
    type: 'file' as const,
    mediaType: picture.mimeType,
    data: { type: 'data' as const, data: picture.base64 }
  }))
  const text = { type: 'text' as const, text: JSON.stringify(details) }
  return { type: 'content', value: Object.keys(details).length > 0 ? [text, ...files] : files }
}
