import { isEmptyObject } from 'es-toolkit/predicate'

import { createDefaultNode, type NodeType, type SceneNode } from '@kalka/scene-graph'

/**
 * A layer on its way between threads: only what sets it apart from a new layer of its type. Most
 * fields of most layers are as new, and each costs the same to copy whatever it holds, so a large
 * document crosses several times faster this way.
 */
export type SerializedNode = [
  id: string,
  fields: Partial<SceneNode> & Pick<SceneNode, 'type'>,
  /** What a new layer has and this one does not. */
  absent?: string[]
]

type Field = keyof SceneNode

/** Every layer has these, even one made before there were such fields. */
const REQUIRED: readonly Field[] = [
  'componentScale',
  'guides',
  'variableAssignmentScales',
  'variableBindingScales'
]

/** Whether a value is a list or record with nothing in it. */
const isEmpty = (value: unknown) =>
  Array.isArray(value) ? value.length === 0 : isEmptyObject(value)

/** A new layer of one type. */
class NewLayer {
  /**
   * Its fields. The copy matters: V8 keeps an object that was filled field by field as a slow
   * dictionary, and a copy of it as a fast object. Layers are copied from this one, and dragging
   * reads thousands of them for each move.
   */
  readonly node: SceneNode
  readonly fields: readonly Field[]
  /** The fields whose list or record each layer needs for itself. */
  readonly #owned: readonly Field[]
  readonly #empty: ReadonlySet<Field>

  constructor(type: NodeType) {
    this.node = { ...createDefaultNode(() => '', type) }
    this.fields = Object.keys(this.node) as Field[]
    this.#owned = this.fields.filter((field) => {
      const value = this.node[field]
      return typeof value === 'object' && value !== null
    })
    this.#empty = new Set(this.#owned.filter((field) => isEmpty(this.node[field])))
  }

  /** Whether the field is as new, as far as a glance tells: lists and records are not gone through. */
  has(field: Field, value: unknown): boolean {
    return value === this.node[field] || (this.#empty.has(field) && isEmpty(value))
  }

  /** A field's value for one more layer. */
  valueOf(field: Field): unknown {
    const value = this.node[field]
    if (!this.#empty.has(field)) return structuredClone(value)
    return Array.isArray(value) ? [] : {}
  }

  /** A layer that is new but for these fields. */
  with(fields: Partial<SceneNode>, id: string): SceneNode {
    const node: SceneNode = { ...this.node, ...fields, id }
    for (const field of this.#owned)
      if (!(field in fields)) Reflect.set(node, field, this.valueOf(field))
    return node
  }
}

/** Takes layers apart for another thread, and puts them together again there. */
export class LayerCodec {
  readonly #newLayers = new Map<NodeType, NewLayer>()

  #newLayer(type: NodeType): NewLayer {
    let layer = this.#newLayers.get(type)
    if (!layer) this.#newLayers.set(type, (layer = new NewLayer(type)))
    return layer
  }

  /** What to send of a layer, which shares its lists and records. */
  write(node: SceneNode): SerializedNode {
    const { id, type } = node
    const like = this.#newLayer(type)
    const fields: SerializedNode[1] = { type }
    let expected = 0
    for (const field of Object.keys(node) as Field[]) {
      const value = node[field]
      const isKnown = field in like.node
      if (isKnown) expected++
      if (isKnown && (field === 'id' || like.has(field, value))) continue
      Reflect.set(fields, field, value)
    }
    // Few layers lack a field, so counting spares looking for one in all the others.
    if (expected === like.fields.length) return [id, fields]
    return [id, fields, like.fields.filter((field) => !(field in node))]
  }

  /** The layer that was sent, which shares nothing with another. */
  read([id, fields, absent = []]: SerializedNode): SceneNode {
    const like = this.#newLayer(fields.type)
    const node = like.with(fields, id)
    for (const field of absent) Reflect.deleteProperty(node, field)
    for (const field of REQUIRED)
      if (node[field] === undefined) Reflect.set(node, field, like.valueOf(field))
    return node
  }
}
