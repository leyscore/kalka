import { cloneRecord } from '#fig/node-change/clone'
import { dropSavedTextLayout } from '#fig/node-change/derived-text/data'
import { pick } from 'es-toolkit/object'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'

import { sameGuid } from '../addresses'
import type {
  ComponentPropAssignment,
  ComponentPropDef,
  ComponentPropRef,
  ComponentPropValue
} from '../types'

/** The value of a component's property in one use of the component. */
export interface PropertyBinding {
  id: GUID
  value: ComponentPropValue
  origin: 'default' | 'assignment'
  /** How deep the instance that assigned the value is; smaller is further out. */
  rank?: number
  ownerId?: string
  /** The values it took the place of, oldest first, which saved overrides may still count on. */
  superseded?: ComponentPropValue[]
}

/** A field of a layer that a property set. */
export interface BoundPropertyClaim {
  definitionId: GUID
  field: 'visible' | 'textData' | 'symbolData' | 'slotContent'
  origin: PropertyBinding['origin']
}

const VALUE_FIELDS = ['boolValue', 'textValue', 'guidValue', 'textDataValue'] as const
const VARIABLE_FIELDS = ['boolValue', 'textValue', 'textDataValue'] as const

function assignedValue({ value, varValue }: ComponentPropAssignment) {
  if (value && VALUE_FIELDS.some((field) => value[field] !== undefined)) return value
  const current = varValue?.value
  if (!current) return undefined
  const component = current.symbolIdValue?.guid
  if (component) return { guidValue: component }
  const field = VARIABLE_FIELDS.find((name) => current[name] !== undefined)
  if (field) return pick(current, [field])
  return current.slotContentIdValue && pick(current, ['slotContentIdValue'])
}

/** The values a component gives its own properties. */
export function componentBindings({ componentPropDefs }: NodeChange): PropertyBinding[] {
  const bindings: PropertyBinding[] = []
  for (const { id, initialValue: value } of (componentPropDefs ?? []) as ComponentPropDef[])
    if (id && value) bindings.push({ id, value, origin: 'default' })
  return bindings
}

/** The values of properties once an instance has assigned some of them. */
export function instanceBindings(
  bindings: readonly PropertyBinding[],
  assignments: readonly ComponentPropAssignment[],
  rank?: number,
  ownerId?: string
): PropertyBinding[] {
  const result = [...bindings]
  for (const assignment of assignments) {
    const { defID: id } = assignment
    const value = assignedValue(assignment)
    if (!id || !value) continue
    const at = result.findIndex((binding) => sameGuid(binding.id, id))
    const binding: PropertyBinding = { id, value, origin: 'assignment', rank, ownerId }
    if (at === -1) {
      result.push(binding)
    } else {
      const { value: previous, superseded = [] } = result[at]
      result[at] = { ...binding, superseded: [...superseded, previous] }
    }
  }
  return result
}

function characters({ textValue, textDataValue }: ComponentPropValue): string | undefined {
  if (typeof textValue === 'string') return textValue
  return textValue?.characters ?? textDataValue?.characters
}

type Binder = (
  record: NodeChange,
  value: ComponentPropValue
) => BoundPropertyClaim['field'] | undefined

/** How a property's value goes into a layer's record, by the field of the layer that follows it. */
const BINDERS: ReadonlyMap<string, Binder> = new Map<string, Binder>([
  [
    'VISIBLE',
    (record, { boolValue }) => {
      if (boolValue === undefined) return undefined
      record.visible = boolValue
      return 'visible'
    }
  ],
  [
    'TEXT_DATA',
    (record, value) => {
      const text = characters(value)
      if (text === undefined) return undefined
      if (record.textData?.characters !== text) dropSavedTextLayout(record)
      record.textData = { ...record.textData, characters: text }
      return 'textData'
    }
  ],
  [
    'OVERRIDDEN_SYMBOL_ID',
    (record, { guidValue }) => {
      if (!guidValue) return undefined
      record.symbolData = { ...record.symbolData, symbolID: { ...guidValue } }
      return 'symbolData'
    }
  ],
  // The content stands beside the record: the frame has no field for it.
  ['SLOT_CONTENT_ID', (_, value) => value.slotContentIdValue && 'slotContent']
])

/** A copy of a layer's record with the values of the properties it follows. */
export function bindSourceProperties(
  source: NodeChange,
  bindings: readonly PropertyBinding[],
  onBound?: (claim: BoundPropertyClaim, binding: PropertyBinding) => void
): NodeChange {
  const record = cloneRecord(source)
  type Ref = ComponentPropRef & { isDeleted?: boolean }
  for (const { defID: id, isDeleted, componentPropNodeField } of (source.componentPropRefs ??
    []) as Ref[]) {
    const binding =
      id && !isDeleted ? bindings.find((candidate) => sameGuid(candidate.id, id)) : undefined
    const field = binding && BINDERS.get(componentPropNodeField)?.(record, binding.value)
    if (!field) continue
    onBound?.({ definitionId: { ...binding.id }, field, origin: binding.origin }, binding)
  }
  return record
}
