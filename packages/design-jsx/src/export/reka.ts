import {
  behaviourToSpec,
  instanceMainComponent,
  readBehaviour,
  slotPropertyId,
  textBinding,
  type Behaviour,
  type BehaviourKind,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { REKA_ELEMENTS, rekaRole, type RekaRole } from '../behaviours'
import type { JSXProp, JSXValue } from './value'

/** Finds a namespace's element by what it does there, such as `Switch.Thumb`. */
function elementWhere(namespace: string, matches: (role: RekaRole) => boolean): string | undefined {
  return Object.keys(REKA_ELEMENTS[namespace] ?? {})
    .map((part) => `${namespace}.${part}`)
    .find((type) => {
      const role = rekaRole(type)
      return role !== undefined && matches(role)
    })
}

/**
 * The namespace that writes a kind of control and its element there. The first that behaves so:
 * a toggle is `Toggle.Root`, though it could be the `Item` of a toggle group.
 */
function controlElement(kind: BehaviourKind) {
  for (const namespace of Object.keys(REKA_ELEMENTS)) {
    const root = elementWhere(namespace, (role) => 'behavesAs' in role && role.behavesAs === kind)
    if (root) return { namespace, root }
  }
  return undefined
}

type SpecValue = NonNullable<ReturnType<typeof behaviourToSpec>['values']>[string]

function bindingValue(binding: SpecValue): JSXValue {
  if (typeof binding === 'string') return binding
  const { property, on, off } = binding
  return { property, on, off }
}

/** What a control's root says about how it behaves. */
function behaviourProps(graph: SceneGraph, root: SceneNode, behaviour: Behaviour): JSXProp[] {
  const { values = {}, numbers, states } = behaviourToSpec(graph, root, behaviour)
  const range = numbers?.value
  return [
    ...Object.entries(values)
      // A value shown as text is the text layer's element.
      .filter(([id]) => !Object.hasOwn(behaviour.texts, id))
      .map(([id, value]): JSXProp => [id === 'value' ? 'modelValue' : id, bindingValue(value)]),
    ['min', range?.min],
    ['max', range?.max],
    ['step', range?.step],
    ['defaultValue', range?.default],
    ['states', typeof states === 'object' ? states.property : states]
  ]
}

function* layersBelow(graph: SceneGraph, layer: SceneNode): Generator<SceneNode> {
  for (const child of graph.getChildren(layer.id)) {
    yield child
    yield* layersBelow(graph, child)
  }
}

/**
 * The layers written as Reka UI elements, collected as the components that have a behaviour are
 * reached: a switch's `Switch.Root` and `Switch.Thumb`, a group's `RadioGroup.Item of="…"`.
 */
export class RekaNames {
  private readonly tags = new Map<string, string>()
  private readonly props = new Map<string, JSXProp[]>()
  private readonly items = new Map<string, string>()
  private readonly implied = new Set<string>()

  constructor(private readonly graph: SceneGraph) {}

  /** The element a layer is written as, when it is Reka's. */
  tagOf(layer: SceneNode): string | undefined {
    return this.tags.get(layer.id)
  }

  /** What an element says beside what its layer looks like. */
  propsOf(layer: SceneNode): JSXProp[] {
    return this.props.get(layer.id) ?? []
  }

  /** The component a group's item is an instance of. */
  itemComponent(layer: SceneNode): string | undefined {
    return this.items.get(layer.id)
  }

  /** Whether a layer is a container that JSX makes by itself, around the elements inside it. */
  isImplied(layer: SceneNode): boolean {
    return this.implied.has(layer.id)
  }

  /** Names the layers of a main component or component set that behaves as a control. */
  add(owner: SceneNode): void {
    if (owner.type !== 'COMPONENT' && owner.type !== 'COMPONENT_SET') return
    const behaviour = readBehaviour(owner)
    const control = behaviour && controlElement(behaviour.kind)
    if (!control) return
    const { namespace, root } = control
    this.tags.set(owner.id, root)
    this.props.set(owner.id, behaviourProps(this.graph, owner, behaviour))

    const partBySlot = new Map(Object.entries(behaviour.parts).map(([part, slot]) => [slot, part]))
    const valueByText = new Map(
      Object.keys(behaviour.texts).map((value) => [textBinding(behaviour, value), value])
    )
    for (const layer of layersBelow(this.graph, owner)) {
      if (layer.type === 'INSTANCE') continue
      const slot = slotPropertyId(layer)
      const part = slot ? partBySlot.get(slot) : undefined
      if (part) this.addPart(namespace, part, layer)
      else if (layer.type === 'TEXT') this.addText(namespace, valueByText, layer)
    }
  }

  private addPart(namespace: string, part: string, container: SceneNode): void {
    const tag = elementWhere(namespace, (role) => 'slot' in role && role.slot === part)
    if (tag) this.tags.set(container.id, tag)
    else this.implied.add(container.id)

    const repeated = elementWhere(namespace, (role) => 'inside' in role && role.inside === part)
    for (const child of this.graph.getChildren(container.id)) {
      if (repeated) this.tags.set(child.id, repeated)
      if (part === 'items' && child.type === 'INSTANCE') this.addItem(namespace, child)
    }
  }

  private addItem(namespace: string, instance: SceneNode): void {
    const main = instanceMainComponent(this.graph, instance)
    if (!main) return
    const parent = main.parentId ? this.graph.getNode(main.parentId) : undefined
    this.tags.set(instance.id, `${namespace}.Item`)
    // A variant goes by its set.
    this.items.set(instance.id, parent?.type === 'COMPONENT_SET' ? parent.id : main.id)
  }

  private addText(
    namespace: string,
    valueByText: ReadonlyMap<string | undefined, string>,
    layer: SceneNode
  ): void {
    const shown = layer.componentPropertyReferences.find(({ field }) => field === 'TEXT')
    const value = shown && valueByText.get(shown.propertyId)
    const tag = value && elementWhere(namespace, (role) => 'shows' in role && role.shows === value)
    if (tag) this.tags.set(layer.id, tag)
  }
}
