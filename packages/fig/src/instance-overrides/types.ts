import type { GUID, NodeChange, VariableConsumptionEntry } from '@kalka/kiwi/fig/codec'
import { isUnsetGuid, UNSET_GUID } from '@kalka/kiwi/fig/guid'

/** Names a layer of an instance by the GUIDs that lead to it from the instance's component. */
interface AddressedRecord {
  guidPath?: { guids?: GUID[] }
}

interface Characters {
  characters?: string
}

/** What a property can hold in either of the forms files keep it in. */
interface PropertyValue {
  boolValue?: boolean
  textDataValue?: Characters
  /** The frame that fills a slot; the all-ones GUID stands for the component's own content. */
  slotContentIdValue?: { guid?: GUID }
}

export interface ComponentPropValue extends PropertyValue {
  textValue?: string | Characters
  guidValue?: GUID
}

/** The form Figma writes now, which variables can take the place of. */
interface VariablePropValue extends PropertyValue {
  textValue?: string
  symbolIdValue?: { guid?: GUID }
}

export interface ComponentPropAssignment {
  defID?: GUID
  value?: ComponentPropValue
  varValue?: { value?: VariablePropValue }
}

export interface ComponentPropDef {
  id?: GUID
  type?: number
  name?: string
  initialValue?: ComponentPropValue
}

/** A layer's field that follows a property of the component around it. */
export interface ComponentPropRef {
  componentPropNodeField: string
  defID?: GUID
}

/** What an instance changes of one of its layers, as the part of a record it replaces. */
export interface SymbolOverride extends AddressedRecord {
  componentPropAssignments?: ComponentPropAssignment[]
  overriddenSymbolID?: GUID
  variableConsumptionMap?: { entries?: VariableConsumptionEntry[] }
  [field: string]: unknown
}

export interface SymbolData {
  symbolID?: GUID
  symbolOverrides?: SymbolOverride[]
  uniformScaleFactor?: number
}

/**
 * What Figma worked out for a layer of an instance and saved with it. Files older than
 * `derivedTextData` have the layout of a text in its `textData`.
 */
export type DerivedSymbolOverride = AddressedRecord &
  Partial<
    Pick<
      NodeChange,
      | 'size'
      | 'transform'
      | 'strokeWeight'
      | 'fontSize'
      | 'letterSpacing'
      | 'lineHeight'
      | 'textData'
      | 'derivedTextData'
      | 'fillGeometry'
      | 'strokeGeometry'
      | 'vectorData'
    >
  >

// The codec's own type of a record says only which component an instance shows.

export function symbolDataOf({ symbolData }: NodeChange): SymbolData | undefined {
  return symbolData
}

export function symbolOverridesOf(record: NodeChange): readonly SymbolOverride[] {
  return symbolDataOf(record)?.symbolOverrides ?? []
}

/** How much larger an instance is than its component, all its lengths included. */
export function uniformScaleOf(record: NodeChange): number {
  return symbolDataOf(record)?.uniformScaleFactor ?? 1
}

export function derivedSymbolDataOf(record: NodeChange): readonly DerivedSymbolOverride[] {
  return (record.derivedSymbolData as DerivedSymbolOverride[] | undefined) ?? []
}

export function propertyAssignmentsOf(record: NodeChange): readonly ComponentPropAssignment[] {
  return (record.componentPropAssignments as ComponentPropAssignment[] | undefined) ?? []
}

/** A record, then each partial record among its overrides, and theirs, in saved order. */
export function* recordWithOverrides(record: NodeChange): Generator<NodeChange> {
  yield record
  for (const override of symbolOverridesOf(record))
    yield* recordWithOverrides(override as NodeChange)
}

/** What every slot property holds until an instance fills it. */
export const DEFAULT_SLOT_CONTENT: Readonly<GUID> = UNSET_GUID

/** The frame a value fills a slot with; none for the component's own content. */
export function assignedSlotContent(value: PropertyValue | undefined): GUID | undefined {
  const content = value?.slotContentIdValue?.guid
  return content && !isUnsetGuid(content) ? content : undefined
}
