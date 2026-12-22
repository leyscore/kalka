import { behaviourArgs, type BehaviourArgs } from '#dom-css/behaviours/args'
import { stateStyles } from '#dom-css/behaviours/states/model'
import { layerClassNames } from '#dom-css/behaviours/states/names'
import { allElements } from '#dom-css/behaviours/states/tree'
import type { StateElement, StateStyles } from '#dom-css/behaviours/states/types'
import { identifierName } from '#dom-css/names'
import { compact } from 'es-toolkit/array'

import {
  behaviourContract,
  behaviourProperties,
  DEFAULT_NUMBER_SETTINGS,
  numberSettings,
  readBehaviour,
  slotPropertyId,
  textBinding,
  type Behaviour,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { SceneGraphToDesignOptions } from '../projection'
import { exportAttributes } from '../tidy/attributes'
import { adaptStyles, drawInput } from './fields'
import { groupItems } from './groups'
import { kindOf, kindSpec, type GeneratedKind } from './kinds'
import { bindProps, componentProps, inputTextLayers } from './props'
import { activeTriggers, pairTabs } from './repeats'
import { LayerRoles, VariantLayers } from './roles'
import type { Choice, ComponentElement, ComponentModel, ComponentNode, ControlValue } from './types'
import { useGenerated, type GeneratedComponents } from './uses'

export interface ComponentModelOptions extends Pick<SceneGraphToDesignOptions, 'vectorElement'> {
  /** The other components being generated, for instances of them to use. */
  generated?: GeneratedComponents
  /** The component's identifier and file name; by default made of its name in the document. */
  name?: string
  /** The same for the component of a group's items; by default the group's with `Item`. */
  itemName?: string
  /** Generates it as the items of a group, which are of this kind, and only for in there. */
  itemKind?: GeneratedKind
}

/** A component whose layers are being told apart. */
interface BehaviourReading {
  kind: GeneratedKind
  behaviour: Behaviour | null
  root: StateElement
  layers: VariantLayers
  roles: LayerRoles
}

/** Marks the layers that draw the behaviour's parts, each of which is the frame of a slot. */
function markParts(
  behaviour: Behaviour,
  root: StateElement,
  layers: VariantLayers,
  roles: LayerRoles
) {
  const known = new Set(behaviourContract(behaviour.kind).parts.map(({ id }) => id))
  const partOfSlot = new Map(
    Object.entries(behaviour.parts).flatMap(([part, slot]) =>
      known.has(part) ? [[slot, part]] : []
    )
  )
  for (const element of allElements(root)) {
    // A frame of a slot reads no words and is no instance, which its key would say.
    if (element === root || element.key.includes('\0')) continue
    const slots = compact(layers.at(element).map(slotPropertyId))
    const part = slots.map((slot) => partOfSlot.get(slot)).find((it) => it !== undefined)
    if (part) roles.add(element, { part })
  }
}

/** The id of the text property that a field's input shows. */
function inputTextOf(kind: GeneratedKind, behaviour: Behaviour | null): string | undefined {
  const { input } = kindSpec(kind)
  return behaviour && input ? textBinding(behaviour, input.value) : undefined
}

/** A text field's words: those of its property, which an empty look makes the placeholder. */
function fieldText(
  graph: SceneGraph,
  owner: SceneNode,
  inputText: string | undefined,
  args: BehaviourArgs
): ControlValue {
  const words = behaviourProperties(graph, owner).find(({ id }) => id === inputText)?.defaultValue
  const [initial, placeholder] = args.filled ? ['', words ?? ''] : [words ?? '', null]
  return { type: 'text', name: 'value', default: initial, placeholder }
}

/** The value a control passes both ways, if there is one. An item has none, as its group has it. */
function controlValue(
  kind: GeneratedKind,
  args: BehaviourArgs,
  isItem: boolean,
  {
    choice,
    behaviour,
    text
  }: {
    choice: Choice | null
    behaviour: Behaviour | null
    text: () => ControlValue
  }
): ControlValue | null {
  if (choice) return { type: 'choice', name: 'value', ...choice }
  const { ranged, input } = kindSpec(kind)
  if (ranged && behaviour) {
    const settings = numberSettings(behaviour, 'value') ?? DEFAULT_NUMBER_SETTINGS
    return { type: 'number', name: 'value', ...settings }
  }
  if (input) return text()
  if (isItem) return null
  const flag = [...args.booleans.values()].find(({ name }) => name !== 'disabled')
  return flag ? { type: 'flag', name: flag.name } : null
}

/** Puts together what is known of each layer as the markup a framework writes. */
function componentTree(styles: StateStyles, roles: LayerRoles): ComponentElement {
  const classes = layerClassNames(styles)
  const toElement = (layer: StateElement): ComponentElement => {
    const { part = null, value, shownBy, slot, text } = roles.of(layer)
    return {
      type: 'element',
      part,
      value,
      shownBy,
      slot,
      tag: layer.tagName,
      className: classes.get(layer) ?? '',
      attrs: exportAttributes(layer.attrs),
      // A prop's words take the place of the design's, and of how those were cut into runs.
      children: text ? [{ type: 'textProp', name: text }] : layer.children.flatMap(toNodes)
    }
  }
  const toNodes = (layer: StateElement['children'][number]): ComponentNode[] => {
    if (layer.type === 'text') return [{ type: 'text', value: layer.text }]
    const className = classes.get(layer) ?? ''
    const { input, use } = roles.of(layer)
    if (input) return input === 'drawn' ? [{ type: 'input', className }] : []
    return [use ? { ...use, className } : toElement(layer)]
  }
  return toElement(styles.root)
}

/** Whether the design draws how the control looks disabled, by itself or as one of its states. */
const drawsDisabled = ({ booleans, states }: BehaviourArgs) =>
  states?.disabled !== undefined || [...booleans.values()].some(({ name }) => name === 'disabled')

/**
 * Finds what each layer is as far as the behaviour goes, and what a tab or a group chooses among.
 * A group's items go before other uses of components: they are the group's own.
 */
function readBehaviourRoles(
  graph: SceneGraph,
  { kind, behaviour, root, layers, roles }: BehaviourReading,
  buildItem: (kind: GeneratedKind) => (owner: SceneNode) => ComponentModel | null
): { choice: Choice | null; item: ComponentModel | null } {
  roles.add(root, { part: 'root' })
  if (behaviour) markParts(behaviour, root, layers, roles)
  const tabs = kind === 'tabs' ? pairTabs(roles) : null
  if (tabs) activeTriggers(new Map(roles.entries()))
  adaptStyles(kind, root, roles)
  const { items } = kindSpec(kind)
  const group = items ? groupItems(graph, layers, roles, buildItem(items)) : null
  return { choice: tabs ?? group?.choice ?? null, item: group?.item ?? null }
}

/**
 * Reads a component set, or a component that stands alone, as a component to generate. Null when
 * its kind of control has no generator yet, or it draws no state of rest to begin with.
 */
export function componentModel(
  graph: SceneGraph,
  owner: SceneNode,
  options: ComponentModelOptions = {}
): ComponentModel | null {
  const { itemKind, name = identifierName(owner.name, 'Component') } = options
  const isItem = itemKind !== undefined
  const behaviour = readBehaviour(owner)
  const kind = behaviour ? (itemKind ?? kindOf(behaviour)) : 'plain'
  const styles = kind && stateStyles(graph, owner, options)
  if (!kind || !styles) return null
  const { root } = styles
  const args: BehaviourArgs = behaviourArgs(graph, owner) ?? { booleans: new Map() }
  const layers = new VariantLayers(graph, owner, styles.restId)
  const roles = new LayerRoles()
  const reading = { kind, behaviour, root, layers, roles }
  const { choice, item } = readBehaviourRoles(graph, reading, (kindOfItems) => (component) => {
    const itemName = options.itemName ?? `${name}Item`
    return componentModel(graph, component, { ...options, name: itemName, itemKind: kindOfItems })
  })
  if (options.generated) useGenerated(graph, root, layers, roles, options.generated)

  const inputText = inputTextOf(kind, behaviour)
  const value = controlValue(kind, args, isItem, {
    choice,
    behaviour,
    text: () => fieldText(graph, owner, inputText, args)
  })
  const taken = new Set(compact(['disabled', 'value', value?.name]))
  const props = componentProps(graph, owner, { args, inputText }, taken)
  const elements = allElements(root)
  const range = value?.type === 'number' ? value : undefined
  drawInput(inputTextLayers(elements, layers, inputText), roles, range)
  bindProps(props, elements, layers, roles)
  // Content for a slot that no layer shows would go nowhere.
  const slots = new Set(elements.map((element) => roles.of(element).slot))
  return {
    name,
    kind,
    styles,
    tree: componentTree(styles, roles),
    value,
    props: props.filter((prop) => prop.type !== 'slot' || slots.has(prop.name)),
    disabled: drawsDisabled(args),
    isItem,
    item,
    args
  }
}
