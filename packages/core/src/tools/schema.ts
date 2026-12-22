/**
 * The contract every tool is written against, whoever calls it: the in-app chat, the MCP server,
 * the CLI, or a browser through WebMCP. A tool states its Valibot input and how it runs once;
 * each caller derives from that what it offers, asks permission for, and undoes.
 */

import { omit } from 'es-toolkit/object'
import * as v from 'valibot'

import type { FigmaAPI } from '#core/figma-api'

type Scoped<Scope extends string, Action extends string> = `${Scope}:${Action}`

export type ToolCapability =
  | Scoped<'document' | 'filesystem' | 'settings', 'read' | 'write'>
  | Scoped<'network', 'access'>
  | Scoped<'code', 'execute'>

/** Only a synchronous tool can promise to touch nothing but layer and variable properties. */
export type ToolExecution =
  | { kind: 'async'; mutation: 'none' | 'view' | 'document' }
  | { kind: 'sync'; mutation: 'none' | 'view' | 'document' | 'properties' }

/** The ways a tool runs, so a definition names one instead of spelling its execution out. */
export const RUN = {
  read: { kind: 'sync', mutation: 'none' },
  view: { kind: 'sync', mutation: 'view' },
  properties: { kind: 'sync', mutation: 'properties' },
  edit: { kind: 'sync', mutation: 'document' },
  readAsync: { kind: 'async', mutation: 'none' },
  editAsync: { kind: 'async', mutation: 'document' }
} as const satisfies Record<string, ToolExecution>

/**
 * `json` results are plain values. `file` results are `{ mimeType, base64, ...metadata }`, an
 * image or a PDF that a caller may pass on as such; an image may bring others along as
 * `images: [{ mimeType, base64 }]`, passed on after it.
 */
export type ToolOutput = 'file' | 'json'

export type ToolInterface = 'ai' | 'mcp' | 'webmcp'

/** Interfaces something is kept from (`false`); one that is not named gets it. */
export type ToolExposure = { [Target in ToolInterface]?: boolean }

interface ToolTraits {
  /** What callers know the tool by: part of the MCP contract, so it does not change. */
  name: string
  /** All that a model is told about the tool, besides its arguments. */
  description: string
  /** `eval` tools are offered only where running scripts is allowed. */
  availability: 'default' | 'eval'
  capabilities: readonly ToolCapability[]
  execution: ToolExecution
  exposure: ToolExposure
  /** Exposure of single arguments, by name. */
  inputExposure: Readonly<Partial<Record<string, ToolExposure>>>
  /** `false` when the tool needs neither geometry nor drawing, so hosts skip loading CanvasKit. */
  requiresCanvasKit?: boolean
  /** `json` when absent. */
  output?: ToolOutput
}

type ToolInput<Entries extends v.ObjectEntries = v.ObjectEntries> = v.StrictObjectSchema<
  Entries,
  undefined
>

export interface ToolDef extends ToolTraits {
  input: ToolInput
  /** Whether the tool changes anything, the view included; follows from `execution`. */
  readonly mutates: boolean
  execute: (figma: FigmaAPI, args: Record<string, unknown>) => unknown
}

/** Traits with a default a definition may leave out. */
type DefaultedTraits = 'availability' | 'capabilities' | 'exposure'

type ToolSpec<Entries extends v.ObjectEntries, Result> = Omit<
  ToolTraits,
  DefaultedTraits | 'execution' | 'inputExposure'
> &
  Partial<Pick<ToolTraits, DefaultedTraits>> & {
    input: ToolInput<Entries>
    inputExposure?: { [Name in keyof Entries & string]?: ToolExposure }
    /** A tool returning a promise has to say it is asynchronous. */
    execution: Result extends PromiseLike<unknown>
      ? Extract<ToolExecution, { kind: 'async' }>
      : ToolExecution
    execute: (figma: FigmaAPI, args: v.InferOutput<ToolInput<Entries>>) => Result
  }

export function defineTool<Entries extends v.ObjectEntries, Result>(
  spec: ToolSpec<Entries, Result>
): ToolDef {
  const execution: ToolExecution = spec.execution
  const access = toolChangesDocument({ execution }) ? 'document:write' : 'document:read'
  return {
    ...spec,
    execution,
    exposure: spec.exposure ?? {},
    inputExposure: spec.inputExposure ?? {},
    capabilities: spec.capabilities ?? [access],
    availability: spec.availability ?? 'default',
    mutates: execution.mutation !== 'none',
    execute: (figma, args) => spec.execute(figma, parseToolArgs(spec.name, spec.input, args))
  }
}

/**
 * Checks the arguments of a call and names the tool with each problem found, as `v.summarize`
 * lays them out. Every caller goes through this, the MCP SDK's own check against the same schema
 * aside. Tool inputs are strict objects: a misspelled or misplaced argument is a problem, never
 * silently dropped.
 */
export function parseToolArgs<Schema extends v.GenericSchema>(
  tool: string,
  schema: Schema,
  args: unknown
): v.InferOutput<Schema> {
  const parsed = v.safeParse(schema, args)
  if (!parsed.success)
    throw new Error(`Invalid arguments for ${tool}:\n${v.summarize(parsed.issues)}`)
  return parsed.output
}

type Executed = Pick<ToolDef, 'execution'>

/** Moving the view is a mutation, yet leaves the document as it was. */
export function toolChangesDocument({ execution: { mutation } }: Executed): boolean {
  return mutation === 'document' || mutation === 'properties'
}

/** Whether a call can run as one property transaction, undone whole when it fails. */
export function isAtomicTool({ execution: { kind, mutation } }: Executed): boolean {
  return kind === 'sync' && mutation === 'properties'
}

export function returnsFile({ output }: Pick<ToolDef, 'output'>): boolean {
  return output === 'file'
}

const offeredTo = (target: ToolInterface, exposure: ToolExposure | undefined): boolean =>
  exposure?.[target] ?? true

export function isToolExposed(tool: Pick<ToolDef, 'exposure'>, target: ToolInterface): boolean {
  return offeredTo(target, tool.exposure)
}

/** The input an interface shows: the tool's own, less the arguments kept from that interface. */
export function toolInputFor(
  { input, inputExposure }: Pick<ToolDef, 'input' | 'inputExposure'>,
  target: ToolInterface
): ToolInput {
  const kept = Object.keys(inputExposure).filter((name) => !offeredTo(target, inputExposure[name]))
  return kept.length > 0 ? v.strictObject(omit(input.entries, kept)) : input
}
