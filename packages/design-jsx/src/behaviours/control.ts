import { omit, pickBy } from 'es-toolkit/object'

import {
  behaviourFromSpec,
  createComponentPropertyId,
  createSlotProperty,
  withBehaviour,
  type BehaviourKind,
  type BehaviourSpec,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { isRecord } from '../validation'
import type { BindingProp } from './index'

type Props = Record<string, unknown>

const RANGE_PROPS = ['min', 'max', 'step'] as const
const BEHAVIOUR_PROPS = [
  ...RANGE_PROPS,
  'defaultValue',
  'modelValue',
  'open',
  'disabled',
  'filled',
  'states'
]

/** The props of a root that are about how it looks. */
export const drawingProps = (props: Props): Props => omit(props, BEHAVIOUR_PROPS)

function isBinding(value: unknown): value is BindingProp {
  return typeof value === 'string' || (isRecord(value) && typeof value.property === 'string')
}

/** The behaviour a root's props ask for, with properties still named rather than found. */
function readSpec(kind: BehaviourKind, props: Props): BehaviourSpec {
  const main = kind === 'collapsible' ? { open: props.open } : { value: props.modelValue }
  const { disabled, filled, states, defaultValue } = props
  const values = pickBy({ ...main, disabled, filled } as Props, isBinding)
  const range = pickBy(
    { min: props.min, max: props.max, step: props.step, default: defaultValue } as Props,
    (value) => typeof value === 'number'
  )
  return {
    kind,
    ...(Object.keys(values).length > 0 && { values: values as BehaviourSpec['values'] }),
    ...(Object.keys(range).length > 0 && { numbers: { value: range } }),
    ...(typeof states === 'string' && { states })
  }
}

/**
 * A component being given a behaviour. Its parts are rendered one by one, in any of its variants;
 * this gives each the property that ties it to the behaviour, then stores the behaviour.
 */
export class ControlBuilder {
  /** Property IDs, shared by a part or value's copies in the different variants. */
  private readonly slots = new Map<string, string>()
  private readonly texts = new Map<string, string>()

  constructor(
    private readonly graph: SceneGraph,
    private readonly kind: BehaviourKind,
    private readonly ownerId: string
  ) {}

  /** Makes `frame` the slot that draws a part. */
  drawPart(part: string, frame: SceneNode): void {
    const propertyId = this.slots.get(part) ?? createComponentPropertyId()
    const made = createSlotProperty(this.graph, frame.id, propertyId)
    if (!made) throw new Error(`<${part}> must be inside a main component`)
    this.slots.set(part, propertyId)
  }

  /** Makes `text` show a value, through a text property called `label` when it is the first. */
  showValue(value: string, text: SceneNode, label: string): void {
    const propertyId = this.texts.get(value) ?? this.defineText(value, text, label)
    const references = text.componentPropertyReferences
    this.graph.updateNode(text.id, {
      componentPropertyReferences: [...references, { propertyId, field: 'TEXT' }]
    })
  }

  private defineText(value: string, text: SceneNode, name: string): string {
    const id = createComponentPropertyId()
    this.texts.set(value, id)
    const defined = this.graph.getNode(this.ownerId)?.componentPropertyDefinitions ?? []
    this.graph.updateNode(this.ownerId, {
      componentPropertyDefinitions: [
        ...defined,
        { id, name, type: 'TEXT', defaultValue: text.text }
      ]
    })
    return id
  }

  /** Stores the behaviour once every part is there. `props` are the root's own. */
  finish(props: Props): void {
    const owner = this.graph.getNode(this.ownerId)
    if (!owner) return
    const behaviour = behaviourFromSpec(this.graph, owner, readSpec(this.kind, props))
    for (const [part, id] of this.slots) behaviour.parts[part] = id
    for (const [value, propertyId] of this.texts) behaviour.texts[value] = { propertyId }
    this.graph.updateNode(this.ownerId, { pluginData: withBehaviour(owner, behaviour) })
  }
}
