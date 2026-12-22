import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import { assetIdsByKey, createTextStyleLookup } from '../node-change/style/lookup'
import { SourceAddresses } from './addresses'
import { componentBindings, instanceBindings, type PropertyBinding } from './bindings/properties'
import { declareVariableBindingUnits } from './bindings/variables'
import {
  nextStep,
  readOverrides,
  takeStep,
  type Choice,
  type Decider,
  type Owner,
  type PropertyClaim
} from './choices'
import { chooseComponent, type AssignmentGroup, type ComponentChoice } from './component-choice'
import { LayerClaims } from './occurrence/claims'
import { createOccurrence, type Contents } from './occurrence/create'
import { InstancePathError, LostStep, namesInstance } from './occurrence/path'
import type { InstanceOccurrence, InterpretInstanceOptions } from './occurrence/types'
import { bindRecord, type BoundRecord } from './record'
import { applyPlacedConstraints } from './resize'
import { applyInstanceLayoutScale } from './scale/layout'
import { createSourceIndex, definitionId, idOf, type SourceIndex } from './source-index'
import { ComponentTrail } from './trail'
import { uniformScaleOf } from './types'

export { resolveOccurrencePath } from './occurrence/path'

const ROOTS = { INSTANCE: 'an instance', SYMBOL: 'a component', CANVAS: 'a page' } as const

/** Reads layers from the records of a document, with what instances show in each place. */
export function createOccurrenceInterpreter(records: readonly NodeChange[]) {
  const live = records.filter(({ phase }) => phase !== 'REMOVED')
  const index = createSourceIndex(live)
  const textStyle = createTextStyleLookup(index.sources, assetIdsByKey(live))
  return createIndexedOccurrenceInterpreter({ ...index, textStyle })
}

/** The same from an index at hand, whose records may be decoded as they are read. */
export function createIndexedOccurrenceInterpreter(index: SourceIndex) {
  const addresses = new SourceAddresses(index)
  const readerOf =
    (type: keyof typeof ROOTS) =>
    (id: string, options: InterpretInstanceOptions = {}): InstanceOccurrence => {
      if (index.sources.get(id)?.type !== type) throw new Error(`Expected ${ROOTS[type]} source`)
      return new LayerReader(index, addresses, options).read(id)
    }
  return { instance: readerOf('INSTANCE'), component: readerOf('SYMBOL'), page: readerOf('CANVAS') }
}

export function interpretInstance(
  records: readonly NodeChange[],
  id: string,
  options?: InterpretInstanceOptions
): InstanceOccurrence {
  return createOccurrenceInterpreter(records).instance(id, options)
}

export function interpretComponent(
  records: readonly NodeChange[],
  id: string,
  options?: InterpretInstanceOptions
): InstanceOccurrence {
  return createOccurrenceInterpreter(records).component(id, options)
}

/** Where a record is read, and what reaches it from further out. */
interface Place {
  rank: number
  bindings: readonly PropertyBinding[]
  choices: readonly Choice[]
  /** Who chose the record as the component of an instance. */
  chosenBy?: Decider
}

/** A component was found to show itself; the instance that brought it in is to be left out. */
class ComponentLoop {
  constructor(readonly instanceId: string) {}
}

/**
 * One read of a layer and all in it.
 *
 * An instance shows its component's layers, changed by its own record and by those of the
 * instances around it, of which the outermost wins. What decides which layers there are, a swap
 * or the value of a property, travels down with the read, so that each layer is read once. The
 * values claimed for layers go on once an instance's layers are read, from the innermost
 * instance out: they are then in the units of the instance that claims them. The bounds Figma
 * saved go on last.
 */
class LayerReader {
  private readonly trail = new ComponentTrail()
  private readonly claims: LayerClaims

  constructor(
    private readonly index: SourceIndex,
    private readonly addresses: SourceAddresses,
    private readonly options: InterpretInstanceOptions
  ) {
    this.claims = new LayerClaims(index, addresses, options)
  }

  read(id: string): InstanceOccurrence {
    const layer = this.layer(id, { rank: 0, bindings: [], choices: [] })
    if (!layer || layer instanceof ComponentLoop)
      throw new Error(`Cyclic component expansion at ${id}`)
    return layer
  }

  /** Nothing for an instance left out, or a loop that an instance further out has to end. */
  private layer(id: string, place: Place): InstanceOccurrence | ComponentLoop | undefined {
    this.options.onProgress?.()
    const saved = this.index.sources.get(id)
    if (!saved) throw new Error(`Missing source node ${id}`)
    const bound = this.withSlotContent(id, bindRecord(saved, place.bindings))
    const { rank, chosenBy = { id, rank } } = place
    const isComponent = saved.type === 'SYMBOL' || place.chosenBy !== undefined
    if (isComponent) this.trail.enter({ componentId: id, rank, chosenBy, choices: place.choices })
    const layer = this.shown(id, bound, place)
    if (isComponent) this.trail.leave()
    if (!(layer instanceof ComponentLoop) || layer.instanceId !== id) return layer
    this.options.onCyclicComponent?.({ instanceId: id })
    return undefined
  }

  /** Without the frame that fills a slot, when the file no longer has it. */
  private withSlotContent(id: string, bound: BoundRecord): BoundRecord {
    const { slotContentId } = bound
    if (!slotContentId || this.index.sources.has(slotContentId)) return bound
    if (!this.options.onMissingSlotContent) throw new Error(`Missing slot content ${slotContentId}`)
    this.options.onMissingSlotContent({ slotId: id, slotContentId })
    return { ...bound, slotContentId: undefined }
  }

  private shown(
    id: string,
    bound: BoundRecord,
    { rank, bindings, choices: outer }: Place
  ): InstanceOccurrence | ComponentLoop {
    const { record, assigned } = bound
    const owner: Owner = { id, rank, mainComponentId: null, unresolved: [] }
    const own = readOverrides(record, owner)
    const inward = [...own.choices, ...outer].sort((a, b) => b.owner.rank - a.owner.rank)
    const choice = chooseComponent(this.index, bound, { id, rank }, inward)
    const contents = this.contents(owner, bound, bindings, choice)
    if (contents instanceof ComponentLoop) return contents

    const layer = createOccurrence(this.index, id, bound, choice, contents)
    this.claims.note(layer, { assigned, replaced: contents.component ? choice.replaced : [] })
    declareVariableBindingUnits(layer, record, uniformScaleOf(record))
    this.finish(layer, contents, record, own.claims, rank)
    for (const diagnostic of owner.unresolved)
      this.options.onUnresolvedAssignment?.({
        ...diagnostic,
        mainComponentId: layer.mainComponentId
      })
    return layer
  }

  private finish(
    layer: InstanceOccurrence,
    { component, isEmptyInstance }: Contents,
    record: NodeChange,
    claims: readonly PropertyClaim[],
    rank: number
  ): void {
    // An instance with nothing to show can still be changed itself.
    const claimable = isEmptyInstance
      ? claims.filter(({ path }) => path.length === 1 && namesInstance(layer, path[0]))
      : claims
    this.claims.apply(layer, rank, claimable)
    applyInstanceLayoutScale(layer, record)
    applyPlacedConstraints(layer, component, record)
    if (record.type === 'INSTANCE' && record.size) layer.properties.size = { ...record.size }
    if (!isEmptyInstance) this.claims.applyDerived(layer, record)
  }

  private contents(
    owner: Owner,
    { record, slotContentId }: BoundRecord,
    bindings: readonly PropertyBinding[],
    choice: ComponentChoice
  ): Contents | ComponentLoop {
    if (choice.component) return this.component(owner, guidToString(choice.component), choice)
    const { rank, id } = owner
    // An instance's own layers fill a slot. They follow no property of the component around it.
    if (slotContentId) return this.children(slotContentId, rank, [], choice.below)
    const scope = record.type === 'SYMBOL' ? ownScope(record, bindings, choice.groups) : bindings
    return this.children(id, rank, scope, choice.below)
  }

  private component(
    owner: Owner,
    id: string,
    { replaced, chosenBy, groups, below }: ComponentChoice
  ): Contents | ComponentLoop {
    if (!this.index.sources.has(id)) {
      if (!this.options.onMissingComponent) throw new Error(`Missing source node ${id}`)
      this.options.onMissingComponent({ ownerId: owner.id, componentId: id })
      return { component: null, children: [], isEmptyInstance: true }
    }
    owner.mainComponentId = definitionId(this.index, id)
    // The values of its properties reach a component as choices that have come all their way.
    const assigned = groups.map(({ from, assignments }): Choice => ({
      owner: { ...owner, ...from },
      path: [],
      taken: 0,
      assignments
    }))
    const crossing =
      replaced.length > 0
        ? below.map((choice) => ({ ...choice, passed: { replaced, taken: choice.taken } }))
        : below
    const choices = [...assigned, ...crossing]
    if (this.trail.isLoop({ componentId: id, chosenBy, choices }))
      return new ComponentLoop(chosenBy.id)
    const component = this.layer(id, { rank: owner.rank + 1, bindings: [], choices, chosenBy })
    if (component instanceof ComponentLoop) return component
    // Left out, the component leaves nothing to show.
    if (!component) return { component: null, children: [], isEmptyInstance: true }
    return { component, children: component.children }
  }

  private children(
    parentId: string,
    rank: number,
    bindings: readonly PropertyBinding[],
    choices: readonly Choice[]
  ): Contents | ComponentLoop {
    const byChild = this.byChild(parentId, choices)
    const children: InstanceOccurrence[] = []
    for (const record of this.index.children.get(parentId) ?? []) {
      const id = idOf(record)
      if (id === undefined) throw new Error('Indexed child has no GUID')
      const child = this.layer(id, {
        rank: rank + 1,
        bindings,
        choices: byChild.get(id) ?? []
      })
      if (child instanceof ComponentLoop) return child
      if (child) children.push(child)
    }
    return { component: null, children }
  }

  /** Choices by the child to go down to, which is or holds the layer their next step names. */
  private byChild(parentId: string, choices: readonly Choice[]): ReadonlyMap<string, Choice[]> {
    const byChild = new Map<string, Choice[]>()
    for (const choice of choices) {
      const step = nextStep(choice)
      if (!step) continue
      const { count, childId, isChild } = this.addresses.locate(parentId, step)
      if (count !== 1) {
        this.reportLost(choice, new LostStep(step, count))
        continue
      }
      const next = isChild ? takeStep(choice) : choice
      byChild.set(childId, [...(byChild.get(childId) ?? []), next])
    }
    return byChild
  }

  /**
   * A choice for a layer that a replaced component had is only out of date. For any other layer
   * that is gone, it is one Figma kept when the layer was deleted; for one of several layers, the
   * path is wrong, which nothing makes good.
   */
  private reportLost({ owner, path, assignments, passed }: Choice, lost: LostStep): void {
    const isOutOfDate = passed?.replaced.some((component) =>
      this.addresses.leadsSomewhere(component, path.slice(passed.taken))
    )
    if (lost.found === 0 && isOutOfDate) return
    const error = new InstancePathError(owner, path, lost)
    if (lost.found > 0 || !this.options.onUnresolvedAssignment) throw error
    owner.unresolved.push({ ...error.diagnostic, assignments: structuredClone(assignments) })
  }
}

/**
 * The properties a component's layers can follow: its own, with the values instances of it
 * assigned, and those of the component it is drawn in, whose slots keep what they are given.
 */
function ownScope(
  record: NodeChange,
  outer: readonly PropertyBinding[],
  groups: readonly AssignmentGroup[]
): readonly PropertyBinding[] {
  let scope = [...outer, ...componentBindings(record)]
  for (const { from, assignments } of groups)
    scope = instanceBindings(scope, assignments, from.rank, from.id)
  return scope
}
