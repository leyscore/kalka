import {
  behaviourFromSpec,
  behaviourOwner,
  behaviourToSpec,
  createComponentPropertyId,
  createSlotProperty,
  emptyBehaviour,
  missingBindings,
  readBehaviour,
  slotOwner,
  slotPropertyId,
  withBehaviour,
  type Behaviour,
  type BehaviourKind,
  type BehaviourNumberSettings,
  type BehaviourSpec,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

/** A behaviour in full, or only its kind, which then has that kind's usual settings. */
type AnyBehaviour = BehaviourKind | BehaviourSpec

/** What scripts name a layer by: a node of the Figma API, or just its id. */
export type NodeRef = string | { readonly id: string }

export function nodeOf(graph: SceneGraph, ref: NodeRef): SceneNode {
  const id = typeof ref === 'object' ? ref.id : ref
  const found = graph.getNode(id)
  if (found) return found
  throw new Error(`No node ${id}`)
}

/**
 * Turns a frame of a main component into a slot, as Create slot does, and gives the name of its
 * slot property. A frame that is a slot already keeps the one it has.
 */
export function makeSlot(graph: SceneGraph, ref: NodeRef): string {
  const frame = nodeOf(graph, ref)
  const isSlot =
    slotPropertyId(frame) !== undefined ||
    createSlotProperty(graph, frame.id, createComponentPropertyId())
  if (!isSlot) {
    const rule = 'it must be a frame inside a main component'
    throw new Error(`${frame.name} cannot become a slot: ${rule}`)
  }
  const propertyId = slotPropertyId(nodeOf(graph, frame.id))
  const properties = slotOwner(graph, frame)?.componentPropertyDefinitions ?? []
  return properties.find(({ id }) => id === propertyId)?.name ?? frame.name
}

/** The groups of a behaviour's bindings, each a record by the id its contract gives the entry. */
type BindingGroup = 'values' | 'numbers' | 'parts'
type Entry<Group extends BindingGroup> = NonNullable<BehaviourSpec[Group]>[string]

/**
 * A component's behaviour as scripts edit it. In the style of the Figma API, it names properties
 * and slots instead of giving their ids, reads what the document holds now, and writes each
 * change at once.
 */
export class BehaviourHandle {
  /** `id` is the component or component set that keeps the behaviour. */
  constructor(
    private readonly graph: SceneGraph,
    readonly id: string
  ) {}

  /** The component and the behaviour it holds now. */
  private now(): [owner: SceneNode, behaviour: Behaviour] {
    const owner = nodeOf(this.graph, this.id)
    const behaviour = readBehaviour(owner)
    if (!behaviour) throw new Error(`${owner.name} no longer has a behaviour`)
    return [owner, behaviour]
  }

  get kind(): BehaviourKind {
    return this.now()[1].kind
  }

  /** The whole behaviour, in the form `kalka.setBehaviour` takes. */
  get spec(): BehaviourSpec {
    return behaviourToSpec(this.graph, ...this.now())
  }

  /** The ids of required values and parts with nothing bound, which the Behaviour section counts. */
  get missing(): string[] {
    return missingBindings(this.graph, ...this.now())
  }

  /** The name of the variant property that draws interaction states; null when there is none. */
  get states(): string | null {
    const { states = null } = this.spec
    return typeof states === 'object' ? (states?.property ?? null) : states || null
  }

  set states(property: string | null) {
    const { states: _replaced, ...rest } = this.spec
    keepBehaviour(this.graph, this.id, property ? { ...rest, states: property } : rest)
  }

  /**
   * Holds a boolean or text value in the property named `property`. Of a variant property, `on`
   * and `off` name the values that stand for true and false; left out, they are guessed from names
   * like On and Off.
   */
  bindValue(valueId: string, property: string, values: { on?: string; off?: string } = {}): this {
    return this.bind('values', valueId, () => ({ property, ...values }))
  }

  /** Changes a number value's minimum, maximum, step or default; those left out stay. */
  setNumber(valueId: string, settings: Partial<BehaviourNumberSettings>): this {
    return this.bind('numbers', valueId, (current) => ({ ...current, ...settings }))
  }

  /**
   * Plays the part `partId` with a slot: a slot property's name, or a frame of the component,
   * which is made a slot first when it is not one.
   */
  bindPart(partId: string, slot: NodeRef): this {
    const isName = typeof slot === 'string' && !this.graph.hasNode(slot)
    const name = isName ? slot : makeSlot(this.graph, slot)
    return this.bind('parts', partId, () => name)
  }

  private bind<Group extends BindingGroup>(
    group: Group,
    id: string,
    entry: (current: Entry<Group> | undefined) => Entry<Group>
  ): this {
    const { spec } = this
    const bound = spec[group] as Record<string, Entry<Group>> | undefined
    const next = { ...spec, [group]: { ...bound, [id]: entry(bound?.[id]) } }
    keepBehaviour(this.graph, this.id, next)
    return this
  }

  /** Takes the behaviour off; the component's properties and slots stay. */
  remove(): void {
    keepBehaviour(this.graph, this.id, null)
  }

  toJSON() {
    const { id, spec, missing } = this
    return { id, ...spec, missing }
  }
}

/** Writes a component's behaviour: a kind with nothing bound yet, a spec by name, or none. */
function keepBehaviour(graph: SceneGraph, ownerId: string, given: AnyBehaviour | null): void {
  const owner = nodeOf(graph, ownerId)
  const behaviour =
    typeof given === 'string'
      ? emptyBehaviour(given)
      : given && behaviourFromSpec(graph, owner, given)
  graph.updateNode(ownerId, { pluginData: withBehaviour(owner, behaviour) })
}

/** A handle on the behaviour of a component; a variant's is that of its set. */
function handleOf(graph: SceneGraph, ref: NodeRef): BehaviourHandle {
  const node = nodeOf(graph, ref)
  const owner = behaviourOwner(graph, node)
  if (owner) return new BehaviourHandle(graph, owner.id)
  throw new Error(`${node.name} is not a main component or component set`)
}

/** The behaviour a layer's component keeps; null when it keeps none. */
export function getBehaviour(graph: SceneGraph, ref: NodeRef): BehaviourHandle | null {
  const handle = handleOf(graph, ref)
  return readBehaviour(nodeOf(graph, handle.id)) ? handle : null
}

/** Gives a main component or component set the behaviour `given`, in place of any it has. */
export function setBehaviour(
  graph: SceneGraph,
  ref: NodeRef,
  given: AnyBehaviour
): BehaviourHandle {
  const component = handleOf(graph, ref)
  keepBehaviour(graph, component.id, given)
  return component
}
