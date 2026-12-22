import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import {
  bindSourceProperties,
  type BoundPropertyClaim,
  type PropertyBinding
} from './bindings/properties'
import type { Decider } from './choices'
import { assignedSlotContent } from './types'

/** A layer's record with the values of the component properties it follows. */
export interface BoundRecord {
  /** The record as it is saved. */
  saved: NodeChange
  record: NodeChange
  claims: BoundPropertyClaim[]
  /** The rank of the instance that assigned each field a value. */
  assigned: ReadonlyMap<string, number>
  /** Who assigned the component it shows. */
  componentFrom?: Decider
  /** The components assigned further in, which that one took the place of. */
  replaced: GUID[]
  /** The frame an instance filled it with, for a slot. */
  slotContentId?: string
}

export function bindRecord(saved: NodeChange, bindings: readonly PropertyBinding[]): BoundRecord {
  const claims: BoundPropertyClaim[] = []
  const assigned = new Map<string, number>()
  const replaced: GUID[] = []
  let componentFrom: Decider | undefined
  let slotContentId: string | undefined
  const record = bindSourceProperties(saved, bindings, (claim, binding) => {
    const { value, origin, rank, ownerId, superseded = [] } = binding
    claims.push(claim)
    if (origin === 'assignment' && rank !== undefined) assigned.set(claim.field, rank)
    if (claim.field === 'slotContent') {
      const content = assignedSlotContent(value)
      slotContentId = content && guidToString(content)
    }
    if (claim.field === 'symbolData') {
      if (rank !== undefined && ownerId) componentFrom = { id: ownerId, rank }
      replaced.push(...superseded.flatMap(({ guidValue }) => guidValue ?? []))
    }
  })
  return { saved, record, claims, assigned, componentFrom, replaced, slotContentId }
}
