import {
  behaviourContract,
  behaviourOwner,
  behaviourProperties,
  booleanBinding,
  findComponentPropertyTargets,
  hasBehaviour,
  instanceMainComponent,
  layerPath,
  partBinding,
  readBehaviour,
  slotPropertyId,
  textBinding,
  type Behaviour,
  type ComponentPropertyDefinition,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

interface BooleanDrawing {
  property: ComponentPropertyDefinition
  binding: NonNullable<ReturnType<typeof booleanBinding>>
}

/** The variant property for hover, pressed, focus and disabled. */
export interface StatesModel {
  name: string
  values: NonNullable<Behaviour['states']>
  /** Its value while nothing happens to the control. */
  rest: string | undefined
  /** Whether the instance in the document is the disabled variant. */
  designedDisabled: boolean
}

/**
 * An instance whose component has a behaviour, seen from an exported or previewed root layer.
 * Every path is a layer path below that root.
 */
export interface ControlModel {
  /** Where the instance itself is. */
  path: string
  behaviour: Behaviour
  kind: Behaviour['kind']
  /** The component property that draws each true/false value, and what it is set to for it. */
  booleans: Record<string, BooleanDrawing>
  /** Whether the instance in the document draws each of those on. */
  designed: Record<string, boolean>
  states: StatesModel | null
  /** The slot frame of each part the behaviour binds. */
  parts: Record<string, string>
  /** The text layer of each text value the behaviour binds, with the words in it. */
  texts: Record<string, { path: string; designed: string }>
  /** The controls placed in the items slot of a group, in order. */
  items: ControlModel[]
  /** Layers that come and go with the control, so may be hidden in the design. */
  reveal: string[]
  /** The panels of tabs, in order. */
  panels: string[]
  /** The triggers of tabs, in order. */
  triggers: string[]
}

/** Builds the model of one instance. Everything about it is read against the same root. */
class ControlReader {
  readonly #graph: SceneGraph
  readonly #rootId: string

  constructor(graph: SceneGraph, rootId: string) {
    this.#graph = graph
    this.#rootId = rootId
  }

  read(instance: SceneNode): ControlModel | null {
    const graph = this.#graph
    const main = instanceMainComponent(graph, instance)
    const owner = main && behaviourOwner(graph, main)
    const behaviour = owner && readBehaviour(owner)
    if (!behaviour) return null

    const { kind } = behaviour
    const properties = new Map(behaviourProperties(graph, owner).map((it) => [it.id, it]))
    const slots = new Map<string, SceneNode>()
    for (const frame of this.#slotFrames(instance)) {
      const propertyId = slotPropertyId(frame)
      if (propertyId && !slots.has(propertyId)) slots.set(propertyId, frame)
    }
    const slot = (part: string | undefined) => {
      const propertyId = part === undefined ? undefined : partBinding(behaviour, part)
      return propertyId ? slots.get(propertyId) : undefined
    }

    const itemsPart = behaviourContract(kind).parts.find((part) => part.items)
    const panels = kind === 'tabs' ? this.#children(slot('panels')).map(this.#path) : []
    const content = kind === 'collapsible' ? slot('content') : undefined
    return {
      path: this.#path(instance),
      kind,
      behaviour,
      ...this.#booleans(instance, main, behaviour, properties),
      states: this.#states(main, behaviour, properties),
      parts: this.#parts(behaviour, slots),
      texts: this.#texts(instance, behaviour),
      items: this.#children(slot(itemsPart?.id)).flatMap((child) => this.read(child) ?? []),
      reveal: content ? [this.#path(content)] : panels,
      panels,
      triggers: kind === 'tabs' ? this.#children(slot('list')).map(this.#path) : []
    }
  }

  readonly #path = (node: SceneNode) => layerPath(this.#graph, this.#rootId, node.id)

  /** The slots of an instance, with those in one of its slots, as a slider's range is in its track. */
  #slotFrames(layer: SceneNode): SceneNode[] {
    return this.#graph.getChildren(layer.id).flatMap((child) => {
      const inside = child.type === 'INSTANCE' ? [] : this.#slotFrames(child)
      return slotPropertyId(child) ? [child, ...inside] : inside
    })
  }

  #children(frame: SceneNode | undefined): SceneNode[] {
    return frame ? this.#graph.getChildren(frame.id) : []
  }

  #booleans(
    instance: SceneNode,
    main: SceneNode,
    behaviour: Behaviour,
    properties: ReadonlyMap<string, ComponentPropertyDefinition>
  ): Pick<ControlModel, 'booleans' | 'designed'> {
    const booleans: ControlModel['booleans'] = {}
    const designed: ControlModel['designed'] = {}
    const assigned = instance.componentPropertyAssignments
    for (const valueId of Object.keys(behaviour.booleans)) {
      const binding = booleanBinding(behaviour, valueId)
      const property = binding && properties.get(binding.propertyId)
      if (!property) continue
      booleans[valueId] = { property, binding }
      const { id, name, type, defaultValue } = property
      // A boolean property is set on the instance; a variant one by which variant it is of.
      designed[valueId] =
        type === 'BOOLEAN'
          ? (Object.hasOwn(assigned, id) ? assigned[id] : defaultValue) === 'true'
          : main.componentPropertyValues[name] === binding.on
    }
    return { booleans, designed }
  }

  #states(
    main: SceneNode,
    { states: values }: Behaviour,
    properties: ReadonlyMap<string, ComponentPropertyDefinition>
  ): StatesModel | null {
    const property = values && properties.get(values.propertyId)
    if (!values || property?.type !== 'VARIANT') return null
    const { name } = property
    const designed: string | undefined = main.componentPropertyValues[name]
    return {
      name,
      values,
      rest: values.rest ?? designed,
      designedDisabled: Boolean(values.disabled) && designed === values.disabled
    }
  }

  #parts(behaviour: Behaviour, slots: ReadonlyMap<string, SceneNode>): ControlModel['parts'] {
    const parts: ControlModel['parts'] = {}
    for (const [part, propertyId] of Object.entries(behaviour.parts)) {
      const frame = slots.get(propertyId)
      if (frame) parts[part] = this.#path(frame)
    }
    return parts
  }

  #texts(instance: SceneNode, behaviour: Behaviour): ControlModel['texts'] {
    const texts: ControlModel['texts'] = {}
    for (const valueId of Object.keys(behaviour.texts)) {
      const propertyId = textBinding(behaviour, valueId)
      if (!propertyId) continue
      const layer = findComponentPropertyTargets(this.#graph, instance, propertyId, {
        strict: false
      })
        .map((target) => target.node)
        .find((node) => node.type === 'TEXT')
      if (layer) texts[valueId] = { path: this.#path(layer), designed: layer.text }
    }
    return texts
  }
}

/**
 * Finds the controls at and below a root layer, keyed by layer path, each before those inside it.
 * An item of a group appears twice: in the group's `items`, and here, since it has values of its
 * own. The preview brings these to life; the export writes components from them.
 */
export function behaviourControls(graph: SceneGraph, rootId: string): Map<string, ControlModel> {
  const controls = new Map<string, ControlModel>()
  const reader = new ControlReader(graph, rootId)
  const root = graph.getNode(rootId)
  const pending = root ? [root] : []
  for (let node = pending.pop(); node; node = pending.pop()) {
    const control = hasBehaviour(graph, node) ? reader.read(node) : null
    if (control) controls.set(control.path, control)
    pending.push(...graph.getChildren(node.id).toReversed())
  }
  return controls
}

/** Whether a control is drawn with a true/false value on; undefined if it has no such value. */
export const drawnOn = ({ designed }: ControlModel, valueId: string): boolean | undefined =>
  Object.hasOwn(designed, valueId) ? designed[valueId] : undefined
