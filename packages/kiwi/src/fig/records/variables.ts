import type { Color, GUID, Optional } from '../types'

/** An asset of a published library, by its key there. */
export interface AssetRef {
  key: string
  version?: string
}

/** A link to a record of this file, or to an asset of a library. */
type Reference = { guid?: GUID; assetRef?: AssetRef }

/** A shared style's link, which holds exactly one of the two. */
export type StyleReference = { guid: GUID; assetRef?: never } | { guid?: never; assetRef: AssetRef }

/** The type of a value as it is stored, and as it reads once its variables are followed. */
type DataTypes = Optional<string, 'dataType' | 'resolvedDataType'>

/** A paint's or effect's field bound to a variable, as `.fig` files keep it (`VariableData`). */
export interface VariableAliasData extends DataTypes {
  value?: { alias?: Reference }
}

/** The value of a variable or of a bound field; `dataType` says which of the fields to read. */
export interface VariableDataEntry extends DataTypes {
  value?: VariableAnyValue
}

export interface VariableAnyValue {
  boolValue?: boolean
  floatValue?: number
  textValue?: string
  colorValue?: Color
  alias?: Reference
  symbolIdValue?: Pick<Reference, 'guid'>
  /** The component property a parameter entry points at (`PropRefValue`). */
  propRefValue?: Optional<GUID, 'defId'>
  mapValue?: { values?: Array<{ key?: string; guidKey?: GUID; value?: VariableDataEntry }> }
  colorArrayValue?: Optional<VariableDataEntry[], 'colors'>
  fontStyleValue?: Optional<VariableDataEntry, 'asString' | 'asFloat' | 'asVariations'>
  expressionValue?: { expressionFunction?: string; expressionArguments?: VariableDataEntry[] }
}

/** One field of a record that takes its value from a variable. */
export interface VariableConsumptionEntry {
  variableField?: string
  nodeField?: number
  variableData?: VariableDataEntry
}

/** A variable's value in one mode of its collection. */
export type VariableDataValuesEntry = { modeID: GUID; variableData: VariableDataEntry }

/** Fields of the records that are variables or collections, and of the records that use them. */
export interface VariableFields
  // The schema declares both maps as the same `VariableDataMap`.
  extends Optional<
    { entries?: VariableConsumptionEntry[] },
    'variableConsumptionMap' | 'parameterConsumptionMap'
  > {
  variableData?: VariableDataEntry
  variableDataValues?: { entries?: VariableDataValuesEntry[] }
  variableResolvedType?: string
  variableScopes?: string[]
  variableSetID?: Reference
  variableSetModes?: Array<{ id: GUID; name: string; sortPosition?: string }>
  codeSyntax?: { entries?: Array<Record<'platform' | 'value', string>> }
}
