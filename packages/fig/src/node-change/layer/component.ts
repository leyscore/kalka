import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import type {
  ComponentPropertyDefinition,
  ComponentPropertyReference,
  ComponentPropertyType,
  SceneNode,
  SlotSettings,
  SymbolLink,
  VariantPropSpec
} from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'
import { parseVariantName } from '@kalka/scene-graph/variant-name'

import { linkedId } from './links'

interface SavedValue {
  boolValue?: boolean
  textValue?: string | { characters?: string }
  guidValue?: GUID
}

interface SavedDefinition {
  id?: GUID
  name?: string
  type?: string
  description?: string
  initialValue?: SavedValue
  preferredValues?: { stringValues?: string[]; instanceSwapValues?: Array<{ key?: string }> }
  slotPropConfig?: Partial<
    Record<'allowPreferredValuesOnly' | 'displayByDefault' | 'stretchChildOnInsert', boolean> &
      Record<'minChildren' | 'maxChildren', number>
  >
}

interface SavedAssignment {
  defID?: GUID
  value?: SavedValue
  /** The same value, in files that write it as a variable's. */
  varValue?: {
    value?: {
      boolValue?: boolean
      textValue?: string
      textDataValue?: { characters?: string }
      symbolIdValue?: { guid?: GUID }
    }
  }
}

const PROPERTY_TYPES = new Map<string | undefined, ComponentPropertyType>([
  ['BOOL', 'BOOLEAN'],
  ['BOOLEAN', 'BOOLEAN'],
  ['INSTANCE_SWAP', 'INSTANCE_SWAP'],
  ['SLOT', 'SLOT'],
  ['TEXT', 'TEXT']
])

/** What a property can drive, by the name or the number a file gives the field. */
const DRIVEN_FIELDS = new Map<unknown, ComponentPropertyReference['field']>([
  [0, 'VISIBLE'],
  ['VISIBLE', 'VISIBLE'],
  [1, 'TEXT'],
  ['TEXT_DATA', 'TEXT'],
  [2, 'INSTANCE_SWAP'],
  ['OVERRIDDEN_SYMBOL_ID', 'INSTANCE_SWAP'],
  [4, 'SLOT_CONTENT'],
  ['SLOT_CONTENT_ID', 'SLOT_CONTENT']
])

/** A property's value as the text Kalka keeps it in. */
function valueText({ boolValue, textValue, guidValue }: SavedValue = {}): string {
  if (typeof boolValue === 'boolean') return String(boolValue)
  if (typeof textValue === 'string') return textValue
  if (textValue) return textValue.characters ?? ''
  return guidValue ? guidToString(guidValue) : ''
}

function assignedText({ value, varValue }: SavedAssignment): string {
  if (value && (value.boolValue ?? value.textValue ?? value.guidValue) !== undefined)
    return valueText(value)
  const { symbolIdValue, boolValue, textValue, textDataValue } = varValue?.value ?? {}
  if (symbolIdValue?.guid) return guidToString(symbolIdValue.guid)
  return valueText({ boolValue, textValue: textValue ?? textDataValue })
}

function slotSettings(saved: NonNullable<SavedDefinition['slotPropConfig']>): SlotSettings {
  const settings: SlotSettings = {
    allowPreferredValuesOnly: saved.allowPreferredValuesOnly ?? false,
    displayEmptyByDefault: saved.displayByDefault ?? false,
    stretchChildOnInsert: saved.stretchChildOnInsert ?? false
  }
  for (const limit of ['minChildren', 'maxChildren'] as const)
    if (saved[limit] !== undefined) settings[limit] = saved[limit]
  return settings
}

function propertyDefinition(
  saved: SavedDefinition & Required<Pick<SavedDefinition, 'id' | 'name'>>,
  nc: NodeChange
): ComponentPropertyDefinition {
  const { name, description, preferredValues, slotPropConfig } = saved
  const type = PROPERTY_TYPES.get(saved.type) ?? 'VARIANT'
  const definition: ComponentPropertyDefinition = {
    id: guidToString(saved.id),
    name,
    type,
    defaultValue: valueText(saved.initialValue),
    variantOptions: undefined,
    preferredValues: undefined
  }
  if (type === 'VARIANT') {
    // A set saved without its values keeps their order apart, which Figma reads them in.
    const orders = nc.stateGroupPropertyValueOrders
    definition.variantOptions =
      preferredValues?.stringValues ?? orders?.find(({ property }) => property === name)?.values
  }
  if (type === 'SLOT' || type === 'INSTANCE_SWAP') {
    definition.preferredValues = preferredValues?.instanceSwapValues?.flatMap(({ key }) =>
      key === undefined ? [] : [key]
    )
  }
  if (description) definition.description = description
  if (type === 'SLOT' && slotPropConfig) definition.slotSettings = slotSettings(slotPropConfig)
  return definition
}

function propertyDefinitions(nc: NodeChange): ComponentPropertyDefinition[] {
  const saved = (nc.componentPropDefs ?? []) as SavedDefinition[]
  return saved.flatMap(({ id, name, ...rest }) =>
    id && name ? [propertyDefinition({ id, name, ...rest }, nc)] : []
  )
}

function propertyReferences(nc: NodeChange): ComponentPropertyReference[] {
  const saved = (nc.componentPropRefs ?? []) as Array<{
    defID?: GUID
    componentPropNodeField?: string | number
    isDeleted?: boolean
  }>
  return saved.flatMap(({ defID, componentPropNodeField, isDeleted }) => {
    const field = DRIVEN_FIELDS.get(componentPropNodeField)
    return defID && field && !isDeleted ? [{ propertyId: guidToString(defID), field }] : []
  })
}

function propertyAssignments(nc: NodeChange): Record<string, string> {
  const assigned: Record<string, string> = {}
  for (const entry of (nc.componentPropAssignments ?? []) as SavedAssignment[])
    if (entry.defID) assigned[guidToString(entry.defID)] = assignedText(entry)
  return assigned
}

function variantSpecs(nc: NodeChange): VariantPropSpec[] {
  const saved = (nc.variantPropSpecs ?? []) as Array<{ propDefId?: GUID; value?: string }>
  return saved.flatMap(({ propDefId, value = '' }) =>
    propDefId ? [{ propDefId: guidToString(propDefId), value }] : []
  )
}

/** A variant's values by property name, from its name where the record does not list them. */
function variantValues(
  name: string | undefined,
  specs: VariantPropSpec[],
  definitions: ComponentPropertyDefinition[]
): Record<string, string> {
  if (specs.length === 0 || definitions.length === 0)
    return name?.includes('=') ? parseVariantName(name) : {}
  const names = new Map(definitions.map((definition) => [definition.id, definition.name]))
  return Object.fromEntries(
    specs.map(({ propDefId, value }) => [names.get(propDefId) ?? propDefId, value])
  )
}

/** Only a set's definitions list variants. */
export function definesVariants(nc: NodeChange): boolean {
  const saved = (nc.componentPropDefs ?? []) as SavedDefinition[]
  return saved.some(({ type }) => type === 'VARIANT')
}

/** What a component is published as, or an instance's component was. */
function publishingFields(nc: NodeChange) {
  const text = (value: unknown) => (typeof value === 'string' ? value : null)
  const links = (nc.symbolLinks ?? []) as Array<Partial<SymbolLink>>
  return {
    componentKey: text(nc.componentKey),
    sourceLibraryKey: text(nc.sourceLibraryKey),
    sharedSymbolVersion: text(nc.sharedSymbolVersion),
    publishedVersion: text(nc.publishedVersion),
    publishId: linkedId(nc.publishID as GUID | undefined),
    overrideKey: linkedId(nc.overrideKey as GUID | undefined),
    isPublishable: nc.isPublishable === true,
    isSymbolPublishable: nc.isSymbolPublishable === true,
    isExposedInstance: nc.propsAreBubbled === true,
    // A component keeps its description in both fields, a style in the second only.
    symbolDescription: text(nc.symbolDescription ?? nc.description) ?? '',
    symbolLinks: links.flatMap(({ uri, displayName, displayText }) =>
      typeof uri === 'string' ? [{ uri, displayName, displayText }] : []
    )
  } satisfies Partial<SceneNode>
}

/** An instance's definitions are its component's, so it keeps none of its own. */
export function componentFields(nc: NodeChange, type: string) {
  const definitions = propertyDefinitions(nc)
  const variantPropSpecs = variantSpecs(nc)
  const component = nc.symbolData?.symbolID
  return {
    componentId: component ? guidToString(component) : '',
    componentPropertyDefinitions: type === 'INSTANCE' ? [] : definitions,
    componentPropertyReferences: propertyReferences(nc),
    componentPropertyAssignments: propertyAssignments(nc),
    componentPropertyValues: variantValues(nc.name, variantPropSpecs, definitions),
    variantPropSpecs,
    ...publishingFields(nc)
  } satisfies Partial<SceneNode>
}
