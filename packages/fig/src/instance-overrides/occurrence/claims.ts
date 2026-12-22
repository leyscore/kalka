import { cloneRecord } from '#fig/node-change/clone'
import { mergeVariableConsumptionMaps } from '#fig/node-change/variable/bindings'
import { mergeVariableModeMaps } from '#fig/node-change/variable/maps'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'

import type { SourceAddresses } from '../addresses'
import { declareVariableBindingUnits } from '../bindings/variables'
import type { PropertyClaim } from '../choices'
import { applyDerivedEntry } from '../derived-symbol-data'
import type { SourceIndex } from '../source-index'
import { yieldToInheritedTextStyle } from '../style/inherited-text'
import { invalidateInheritedTextData } from '../text-provenance'
import { derivedSymbolDataOf } from '../types'
import { followPath, followStep, InstancePathError, LostStep, namesInstance } from './path'
import type { InstanceOccurrence, InterpretInstanceOptions } from './types'

/** What was decided for a layer while it was read, which claims for it have to go by. */
interface Decided {
  /** The rank of the instance that assigned each field a value. */
  assigned: ReadonlyMap<string, number>
  replaced: readonly GUID[]
}

/** Puts what instances say of their layers on layers already read, in one read of a file. */
export class LayerClaims {
  private readonly decided = new WeakMap<InstanceOccurrence, Decided>()

  constructor(
    private readonly index: SourceIndex,
    private readonly addresses: SourceAddresses,
    private readonly options: InterpretInstanceOptions
  ) {}

  note(layer: InstanceOccurrence, decided: Decided): void {
    this.decided.set(layer, decided)
  }

  /** Sets the values an instance claims. Instances further out come later, and so win. */
  apply(owner: InstanceOccurrence, rank: number, claims: readonly PropertyClaim[]): void {
    for (const { path, values } of claims) {
      const layer = this.layerAt(owner, path)
      if (!layer) continue
      const claimed = this.claimable(layer, rank, values)
      if (isEmptyObject(claimed)) continue
      this.set(layer, claimed)
      owner.propertyClaims.push({
        declaredBy: owner.sourceId,
        path: structuredClone(path),
        properties: structuredClone(claimed)
      })
    }
  }

  /** Sets the bounds Figma saved for an instance's layers. Its own are on its record. */
  applyDerived(owner: InstanceOccurrence, record: NodeChange): void {
    if (!this.options.derivedBounds) return
    for (const entry of derivedSymbolDataOf(record)) {
      const path = entry.guidPath?.guids ?? []
      const layer = path.length > 0 ? this.layerAt(owner, path) : undefined
      if (layer && layer !== owner) applyDerivedEntry(layer, entry)
    }
  }

  /** The values left once properties assigned further out, and the text's style, have theirs. */
  private claimable(
    layer: InstanceOccurrence,
    rank: number,
    values: PropertyClaim['values']
  ): PropertyClaim['values'] {
    const assigned = this.decided.get(layer)?.assigned
    const claimed = Object.fromEntries(
      Object.entries(values).filter(([field]) => (assigned?.get(field) ?? rank) >= rank)
    )
    if (this.index.textStyle) yieldToInheritedTextStyle(layer, claimed, this.index.textStyle)
    return claimed
  }

  private set(layer: InstanceOccurrence, claimed: NodeChange): void {
    const { properties } = layer
    declareVariableBindingUnits(layer, claimed)
    invalidateInheritedTextData(properties, claimed)
    // Maps of variables and modes add to those of the layer, where they do not name the same.
    const maps = {
      ...mergeVariableConsumptionMaps(properties, claimed),
      ...mergeVariableModeMaps(properties, claimed)
    }
    Object.assign(properties, cloneRecord(claimed), maps)
    layer.hasOwnName ||= 'name' in claimed
  }

  private layerAt(
    owner: InstanceOccurrence,
    path: readonly GUID[]
  ): InstanceOccurrence | undefined {
    const layer = followPath(owner, path)
    if (!(layer instanceof LostStep)) return layer
    if (layer.found === 0 && this.wasReplaced(owner, path)) return undefined
    const { sourceId: id, mainComponentId } = owner
    const error = new InstancePathError({ id, mainComponentId }, path, layer)
    if (!this.options.onUnresolvedProperty) throw error
    this.options.onUnresolvedProperty(error.diagnostic)
    return undefined
  }

  /** Whether a path led to a layer of a component that another took the place of on the way. */
  private wasReplaced(owner: InstanceOccurrence, path: readonly GUID[]): boolean {
    let layer = owner
    for (const [at, step] of path.entries()) {
      const rest = path.slice(at)
      const replaced = this.decided.get(layer)?.replaced ?? []
      if (replaced.some((component) => this.addresses.leadsSomewhere(component, rest))) return true
      if (at === 0 && namesInstance(layer, step)) continue
      const next = followStep(layer, step)
      if (next instanceof LostStep) return false
      layer = next
    }
    return false
  }
}
