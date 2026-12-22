import { difference } from '#dom-css/behaviours/states/rules'
import type { StateElement, StateNode } from '#dom-css/behaviours/states/types'
import { claimName } from '#dom-css/names'
import type { DesignStyleDeclaration } from '#dom-css/types'
import { isEmptyObject } from 'es-toolkit/predicate'
import { kebabCase } from 'es-toolkit/string'

import { declarationsWhere, isPlacement } from './placement'
import type { LayerRoles } from './roles'
import type { Choice, LayerRole } from './types'

/** A part there is one of for every value, such as the trigger of each tab. */
export type RepeatedPart = Required<Pick<LayerRole, 'part' | 'value'>>

export const childElements = (parent: StateElement | undefined): StateElement[] =>
  parent?.children.filter((child) => child.type === 'element') ?? []

/** All the words in a layer. */
export const wordsOf = (node: StateNode): string =>
  node.type === 'text' ? node.text : node.children.map(wordsOf).join(' ')

/** Makes a value of each label, such as `account`; one without words goes by its position. */
export function valuesOf(labels: readonly string[]): string[] {
  const taken = new Set<string>()
  return labels.map((label, at) => claimName(kebabCase(label) || `${at}`, taken))
}

/**
 * Pairs the layers in the list of tabs with those in the panels, by position, under a value made
 * of what the tab reads. The first is open at the start; null when there are no tabs.
 */
export function pairTabs(roles: LayerRoles): Choice | null {
  const triggers = childElements(roles.part('list'))
  const panels = childElements(roles.part('panels'))
  const options = valuesOf(triggers.map(wordsOf))
  for (const [at, value] of options.entries()) {
    roles.add(triggers[at], { part: 'trigger', value })
    if (at < panels.length) roles.add(panels[at], { part: 'content', value })
  }
  return options.length > 0 ? { options, default: options[0] } : null
}

/** What makes a layer that looks like `from` look like `to`, wherever either is placed. */
const lookChange = (from: DesignStyleDeclaration, to: DesignStyleDeclaration) =>
  declarationsWhere(difference(from, to), (property) => !isPlacement(property))

/** Finds in `parent` what `child` is among `siblings`: the first Icon, or the second Label. */
function namesake(
  child: StateElement,
  siblings: StateElement,
  parent: StateElement
): StateElement | undefined {
  const sameName = (it: StateElement) => it.name === child.name
  const position = childElements(siblings).filter(sameName).indexOf(child)
  return childElements(parent).filter(sameName).at(position)
}

/** The looks of an open and a closed tab, being given to one trigger and the layers inside it. */
interface TriggerLooks {
  trigger: StateElement
  /** Whether the trigger is the one the design draws open, which has to rest closed too. */
  drawnOpen: boolean
}

function giveLooks(
  layer: StateElement,
  open: StateElement,
  closed: StateElement,
  looks: TriggerLooks
): void {
  if (looks.drawnOpen) {
    const change = lookChange(open.base, closed.base)
    const kept = declarationsWhere(layer.base, (property) => change[property] !== 'unset')
    layer.base = { ...kept, ...declarationsWhere(change, (_, value) => value !== 'unset') }
  }
  // Measured from how this very layer rests, which may be unlike the other closed ones.
  const style = lookChange(layer.base, open.base)
  if (!isEmptyObject(style))
    layer.rules.push({
      conditions: [{ type: 'state', value: 'active' }],
      on: looks.trigger,
      style
    })
  for (const child of childElements(layer)) {
    const inOpen = namesake(child, layer, open)
    const inClosed = namesake(child, layer, closed)
    if (inOpen && inClosed) giveLooks(child, inOpen, inClosed, looks)
  }
}

/**
 * The design draws the first tab open and the rest closed. Here any of them can be either: all
 * rest closed, and take the look of the first while Reka or Radix marks them active. Layers inside
 * go by their names, and one that has no namesake in the first two stays as it was drawn.
 */
export function activeTriggers(roles: ReadonlyMap<StateElement, LayerRole>): void {
  const triggers = [...roles].flatMap(([layer, { part }]) => (part === 'trigger' ? [layer] : []))
  if (triggers.length < 2) return
  // Copies, since the first two are about to change along with the others.
  const [open, closed] = structuredClone(triggers.slice(0, 2))
  for (const trigger of triggers)
    giveLooks(trigger, open, closed, { trigger, drawnOpen: trigger === triggers[0] })
}
