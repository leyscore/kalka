import type { SceneNode } from '@kalka/scene-graph'

import { LAYER, type LayerHandle } from './layer'

/** A property of a Figma node, over the layer behind it. */
export interface Readable<Value> {
  get: (layer: LayerHandle) => Value
}

export interface Writable<Value> extends Readable<Value> {
  set: (layer: LayerHandle, value: Value) => void
}

/** Properties by the name scripts use. */
export type PropertyTable = Record<
  string,
  Readable<unknown> & { set?: (layer: LayerHandle, value: never) => void }
>

/** Methods by the name scripts use; each takes the layer first. */
export type MethodTable = Record<string, (layer: LayerHandle, ...args: never[]) => unknown>

type ValueOf<Property> = Property extends Readable<infer Value> ? Value : never

/** The properties of a table as a node has them, those without a setter read-only. */
export type PropertiesOf<Table> = {
  [Name in keyof Table as Table[Name] extends { set: unknown } ? Name : never]: ValueOf<Table[Name]>
} & {
  readonly [Name in keyof Table as Table[Name] extends { set: unknown } ? never : Name]: ValueOf<
    Table[Name]
  >
}

export type MethodsOf<Table> = {
  readonly [Name in keyof Table]: Table[Name] extends (
    layer: LayerHandle,
    ...args: infer Args
  ) => infer Result
    ? (...args: Args) => Result
    : never
}

export interface LayerNode {
  readonly [LAYER]: LayerHandle
}

/** Enumerations read as plain strings, which is how scripts write them. */
type Stored<Field extends keyof SceneNode> = SceneNode[Field] extends string
  ? string
  : SceneNode[Field]

/** A property the layer stores as Figma has it, under `field`. */
export function stored<Field extends keyof SceneNode>(field: Field): Writable<Stored<Field>> {
  return {
    get: ({ node }) => node[field] as Stored<Field>,
    set: (layer, value) => layer.change({ [field]: value })
  }
}

/** As `stored`, for a property whose every edit counts as an override, even one that changes nothing. */
export function overriding<Field extends keyof SceneNode>(field: Field): Writable<Stored<Field>> {
  return {
    get: ({ node }) => node[field] as Stored<Field>,
    set(layer, value) {
      layer.requireEditable()
      layer.override({ [field]: value })
    }
  }
}

/** `property`, for one that layers inside an instance always take from their component. */
export function followed<Value>(
  name: string,
  figmaName: Parameters<LayerHandle['claim']>[0],
  { get, set }: Writable<Value>
): Writable<Value> {
  return {
    get,
    set(layer, value) {
      layer.claim(figmaName, name)
      set(layer, value)
    }
  }
}

/** Gives `target`, a node or the prototype of nodes, the properties of a table. */
export function defineProperties(
  target: object,
  properties: PropertyTable,
  attributes: Pick<PropertyDescriptor, 'configurable' | 'enumerable'> = {}
): void {
  for (const [name, { get, set }] of Object.entries(properties)) {
    Object.defineProperty(target, name, {
      ...attributes,
      get(this: LayerNode) {
        return get(this[LAYER])
      },
      set:
        set &&
        function (this: LayerNode, value: unknown) {
          set(this[LAYER], value as never)
        }
    })
  }
}

/** Gives `target`, a node or the prototype of nodes, the methods of a table. */
export function defineMethods(
  target: object,
  methods: MethodTable,
  attributes: Pick<PropertyDescriptor, 'configurable' | 'enumerable'> = {}
): void {
  for (const [name, method] of Object.entries(methods)) {
    Object.defineProperty(target, name, {
      ...attributes,
      value(this: LayerNode, ...args: never[]) {
        return method(this[LAYER], ...args)
      }
    })
  }
}
