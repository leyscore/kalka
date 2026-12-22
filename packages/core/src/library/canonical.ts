import { uniq } from 'es-toolkit/array'

import { contentPluginData, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { assertLibraryAssetKey, isAssetRoot, isValidLibraryAssetKey, stableKeyOf } from './keys'

/**
 * The text library content is hashed as. Published revisions are named after these hashes, so
 * the text for a given layer is a file format: `tests/library/canonical.test.ts` pins it, and a change here
 * makes every published library look modified.
 *
 * The rules are those of `JSON.stringify` with object keys in one order (index-like keys first,
 * by number, then the others by code unit), undefined properties left out, and bytes written as
 * `{"$bytes":[…]}`. The text is written directly, field by field: a large library comes to
 * hundreds of megabytes, which as sorted copies of its objects would be many times that.
 */

const LARGEST_INDEX_KEY = 4_294_967_294

function isIndexKey(key: string): boolean {
  const first = key.charCodeAt(0)
  if (!(first >= 48 && first <= 57)) return false
  const index = Number(key)
  return index <= LARGEST_INDEX_KEY && String(index) === key
}

function sortKeys(keys: string[]): string[] {
  // Code unit order, not a locale's.
  keys.sort()
  if (!keys.some(isIndexKey)) return keys
  const indexes = keys.filter(isIndexKey).sort((a, b) => Number(a) - Number(b))
  return [...indexes, ...keys.filter((key) => !isIndexKey(key))]
}

/** Adds an item after a comma. Cutting a first comma off at the end would copy the whole text. */
function join(items: string, item: string): string {
  return items === '' ? item : `${items},${item}`
}

/** The text of a value, or undefined for one JSON has no text for. */
function write(value: unknown): string | undefined {
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value)
    case 'number':
      return Number.isFinite(value) ? String(value) : 'null'
    case 'boolean':
      return value ? 'true' : 'false'
    case 'object':
      break
    default:
      return JSON.stringify(value)
  }
  if (value === null) return 'null'
  if (value instanceof Uint8Array) return `{"$bytes":[${value.join(',')}]}`
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    let text = ''
    for (const item of value) text = join(text, write(item) ?? 'null')
    return `[${text}]`
  }
  let text = ''
  for (const key of sortKeys(Object.keys(value))) {
    const written = write(Reflect.get(value, key))
    if (written !== undefined) text = join(text, `${JSON.stringify(key)}:${written}`)
  }
  return `{${text}}`
}

/** A value's canonical text. */
export function canonicalJSONString(value: unknown): string {
  return write(value) ?? 'undefined'
}

const encoder = new TextEncoder()

/** The SHA-256 of a text, in hexadecimal. */
export async function textHash(text: string): Promise<string> {
  if (typeof crypto === 'undefined') {
    throw new TypeError('Web Crypto is required to hash library content')
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
  let hex = ''
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0')
  return hex
}

/** The hash of a value, equal for values with the same canonical text. */
export function contentHash(value: unknown): Promise<string> {
  return textHash(canonicalJSONString(value))
}

/** Fields that say where a layer is or what was computed for it, not what it looks like. */
const LEFT_OUT = new Set<string>([
  'id',
  'name',
  'parentId',
  'childIds',
  'source',
  'librarySource',
  'symbolDescription',
  'instanceIndex',
  'instanceOverrides',
  'componentPropertyAssignments',
  'textPicture',
  'componentId',
  'derivedLayout',
  'derivedTextGlyphs'
] satisfies Array<keyof SceneNode | 'instanceIndex'>)

const FIGMA_LINE_HEIGHT = 17
const FIGMA_FONT_FEATURES = '[{"tag":"LIGA","enabled":true},{"tag":"CALT","enabled":true}]'

/**
 * Fields a trip through a `.fig` file rewrites without changing the layer: automatic line
 * height, default font features, and normal blending spelled out on a fill.
 */
const NORMALIZED: Partial<Record<string, (value: unknown) => string | undefined>> = {
  lineHeight: (value) => (value === FIGMA_LINE_HEIGHT ? 'null' : write(value)),
  fontFeatures: (value) => (JSON.stringify(value) === FIGMA_FONT_FEATURES ? '[]' : write(value)),
  fills: (value) => {
    if (!Array.isArray(value)) return write(value)
    return write(
      value.map((paint: unknown) => {
        if (!paint || typeof paint !== 'object' || Array.isArray(paint)) return paint
        if (Reflect.get(paint, 'blendMode') !== 'NORMAL') return paint
        return { ...paint, blendMode: undefined }
      })
    )
  }
}

const contentOf = (pluginData: SceneNode['pluginData']) =>
  pluginData.length === 0 ? pluginData : contentPluginData(pluginData)

function fieldWriter(key: keyof SceneNode): FieldWriter {
  const label = `${JSON.stringify(key)}:`
  const writeValue = NORMALIZED[key] ?? write
  // Most fields of most layers hold what the layer before held, so its text is used again.
  let previous: unknown
  let text = ''
  return (node) => {
    // Plugin content such as a behaviour is part of the asset; its bookkeeping is not.
    const value: unknown = key === 'pluginData' ? contentOf(node.pluginData) : node[key]
    if (value === previous) return text
    const written = writeValue(value)
    previous = value
    text = written === undefined ? '' : label + written
    return text
  }
}

/** The key that names a published component in every revision; throws when nothing stable names it. */
export function stableAssetKey(node: SceneNode): string {
  const key = stableKeyOf(node)
  if (!key) throw new Error(`Component ${node.name} has no stable library asset key`)
  assertLibraryAssetKey(key)
  return key
}

interface ComponentText {
  text: string
  /** Every component written inside, which must not be open where the text is reused. */
  inside: ReadonlySet<string>
}

/** Writes a layer's field as `"key":value`, or as nothing when it is left out. */
type FieldWriter = (node: SceneNode) => string

/** The fields to write for layers that have `keys`, in order. */
interface LayerShape {
  keys: readonly string[]
  writers: FieldWriter[]
}

/**
 * Writes the canonical text of a graph's layers. An instance's text holds its component's in
 * full, so a change to a component shows in all that use it; the writer keeps each component's
 * text, as a library repeats a few icons and buttons thousands of times.
 */
export class LayerWriter {
  readonly #graph: SceneGraph
  readonly #components = new Map<string, ComponentText>()
  /** Components being written, outermost first; one met again inside itself is left out. */
  readonly #open: string[] = []
  readonly #inside: Array<Set<string>> = []
  #shapes: LayerShape[] = []

  constructor(graph: SceneGraph) {
    this.#graph = graph
  }

  /** The text of an asset, in which a use of the asset inside itself is left out. */
  asset(root: SceneNode): string {
    return this.layer(root, [root.id])
  }

  /** The text of a layer, met inside the components of `open`. */
  layer(node: SceneNode, open: Iterable<string> = []): string {
    this.#open.push(...open)
    try {
      return this.#layer(node)
    } finally {
      this.#open.length = 0
      this.#inside.length = 0
    }
  }

  #layer(node: SceneNode): string {
    let text = ''
    for (const writeField of this.#shapeOf(node).writers) {
      const field = writeField(node)
      if (field !== '') text = join(text, field)
    }
    return `{${text}}`
  }

  /** Layers come in a handful of shapes, as only a few fields are optional. */
  #shapeOf(node: SceneNode): LayerShape {
    const keys = Object.keys(node)
    const known = this.#shapes.find(
      (shape) =>
        shape.keys.length === keys.length && shape.keys.every((key, at) => key === keys[at])
    )
    if (known) return known
    const own = keys.filter((key) => !LEFT_OUT.has(key))
    const writers = sortKeys(uniq([...own, ...Object.keys(this.#references)])).map(
      (key) => this.#references[key] ?? fieldWriter(key as keyof SceneNode)
    )
    const shape = { keys, writers }
    this.#shapes.push(shape)
    return shape
  }

  /** What stands in a layer's text for the layers it refers to. */
  readonly #references: Partial<Record<string, FieldWriter>> = {
    componentKey: (node) => {
      const component = this.#componentOf(node)
      const key = component && stableKeyOf(component)
      // A variant often has no key. Its text, which follows, still tells it from another.
      return `"componentKey":${key && isValidLibraryAssetKey(key) ? JSON.stringify(key) : 'null'}`
    },
    componentDependency: (node) => {
      const component = this.#componentOf(node)
      return `"componentDependency":${component ? this.#component(component) : 'null'}`
    },
    children: (node) => {
      let children = ''
      for (const id of node.childIds) {
        const child = this.#graph.getNode(id)
        if (child) children = join(children, this.#layer(child))
      }
      return `"children":[${children}]`
    }
  }

  #componentOf(node: SceneNode): SceneNode | undefined {
    const component = node.componentId ? this.#graph.getNode(node.componentId) : undefined
    return isAssetRoot(component) ? component : undefined
  }

  #component(component: SceneNode): string {
    const { id } = component
    for (const inside of this.#inside) inside.add(id)
    if (this.#open.includes(id)) return 'null'
    const known = this.#components.get(id)
    if (known && !this.#open.some((open) => known.inside.has(open))) {
      for (const inside of this.#inside) for (const each of known.inside) inside.add(each)
      return known.text
    }

    const inside = new Set<string>()
    const outer = [...this.#open]
    this.#open.push(id)
    this.#inside.push(inside)
    const text = this.#layer(component)
    this.#inside.pop()
    this.#open.pop()
    // Text cut short because of where it was written says nothing about elsewhere.
    if (!outer.some((open) => inside.has(open))) this.#components.set(id, { text, inside })
    return text
  }
}

/** A layer's canonical content as a value; `open` are the components it is already inside. */
export function canonicalLibraryNode(
  graph: SceneGraph,
  node: SceneNode,
  open: ReadonlySet<string> = new Set()
): unknown {
  const content: unknown = JSON.parse(new LayerWriter(graph).layer(node, open))
  return content
}
