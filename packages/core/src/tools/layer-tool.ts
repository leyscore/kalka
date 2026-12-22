import * as v from 'valibot'

import type { FigmaAPI, FigmaNodeProxy } from '#core/figma-api'

import { text } from './input'
import { notFound } from './layers'
import { defineTool, RUN, type ToolDef, type ToolExposure } from './schema'

type LayerArgs<Entries extends v.ObjectEntries> = { id: string } & v.InferOutput<
  v.StrictObjectSchema<Entries, undefined>
>

interface LayerToolSpec<Entries extends v.ObjectEntries> {
  name: string
  description: string
  /** What the tool changes; it only reads when absent. */
  changes?: 'document' | 'properties'
  /** What the `id` argument is said to be. */
  id?: string
  input?: Entries
  exposure?: ToolExposure
  requiresCanvasKit?: boolean
  run: (layer: FigmaNodeProxy, args: LayerArgs<Entries>, figma: FigmaAPI) => unknown
}

/**
 * A tool about one layer, which the call names with `id`: it adds that argument, finds the layer,
 * and answers for `run` when there is none.
 */
export function layerTool<const Entries extends v.ObjectEntries = Record<never, never>>(
  spec: LayerToolSpec<Entries>
): ToolDef {
  const { name, description, changes = 'read', exposure, requiresCanvasKit } = spec
  return defineTool({
    name,
    description,
    exposure,
    requiresCanvasKit,
    execution: changes === 'document' ? RUN.edit : RUN[changes],
    input: v.strictObject({ id: text(spec.id ?? 'Node ID'), ...spec.input }),
    execute(figma, args) {
      const layer = figma.getNodeById(args.id)
      // The schema above checked these arguments; its spread is more than TypeScript can follow.
      return layer ? spec.run(layer, args as LayerArgs<Entries>, figma) : notFound(args.id)
    }
  })
}

type Settable<Value> = {
  [Property in keyof FigmaNodeProxy]-?: Value extends FigmaNodeProxy[Property] ? Property : never
}[keyof FigmaNodeProxy]

/** The layer property, or properties, each argument of a tool stands for. */
export type LayerProperties<Args> = {
  readonly [Name in keyof Args]?:
    | Settable<NonNullable<Args[Name]>>
    | readonly Settable<NonNullable<Args[Name]>>[]
}

/**
 * Sets on `layer` the property behind each argument that was given, in the order `properties`
 * lists them, and returns the names of those it set.
 */
export function setLayerProperties<Args extends object>(
  layer: FigmaNodeProxy,
  args: Args,
  properties: LayerProperties<Args>
): string[] {
  const given = new Map(Object.entries(args))
  const set: string[] = []
  for (const [argument, target] of Object.entries(properties)) {
    const value: unknown = given.get(argument)
    if (value === undefined) continue
    for (const property of [target].flat()) {
      Object.assign(layer, { [String(property)]: value })
      set.push(String(property))
    }
  }
  return set
}
