import {
  derivedSymbolDataOf,
  symbolOverridesOf,
  type DerivedSymbolOverride,
  type SymbolOverride
} from '#fig/instance-overrides/types'
import { prototypeVariableReferences } from '#fig/node-change/prototype-variables'
import { variableConsumptionEntries } from '#fig/node-change/variable/bindings'
import { visitVariableReferences } from '#fig/node-change/variable/expression'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'

import { normalizeComponentPropertyRecords } from '../property-records'
import { createResourceResolver } from '../resource-reference'
import { STYLE_REFERENCE_FIELDS } from '../style-dependencies'

type Reference = NodeChange['variableSetID']

/** A variable, mode set or style that a record names by a key the file knows nothing of. */
export interface BindingReferenceDiagnostic {
  sourceId: string
  /** The layer it is for, when an instance names it for a layer in it. */
  path: readonly GUID[]
  field: string
  key: string
}

type Report = (diagnostic: BindingReferenceDiagnostic) => void

/** What a record names, by the field that does, apart from what its overrides name. */
function* namedIn(record: NodeChange): Generator<[field: string, reference: Reference]> {
  for (const { variableField = 'unknown', variableData } of variableConsumptionEntries(record)) {
    const references: Reference[] = []
    visitVariableReferences(variableData, (reference) => references.push(reference))
    for (const reference of references) yield [variableField, reference]
  }
  for (const field of ['fillPaints', 'strokePaints'] as const)
    for (const { colorVar } of record[field] ?? []) yield [field, colorVar?.value?.alias]
  const modes = record.variableModeBySetMap as
    | { entries?: Array<{ variableSetID?: Reference }> }
    | undefined
  for (const { variableSetID } of modes?.entries ?? [])
    yield ['variableModeBySetMap', variableSetID]
  for (const reference of prototypeVariableReferences(record.prototypeInteractions))
    yield ['prototypeInteractions', reference]
  for (const field of STYLE_REFERENCE_FIELDS) yield [field, record[field]]
}

/** A record, then what it says of the layers in it, each with the path to its layer. */
function* partsOf(
  record: NodeChange,
  path: readonly GUID[] = []
): Generator<[NodeChange, readonly GUID[]]> {
  yield [record, path]
  const parts: readonly (SymbolOverride | DerivedSymbolOverride)[] = [
    ...symbolOverridesOf(record),
    ...derivedSymbolDataOf(record)
  ]
  for (const part of parts)
    yield* partsOf(part as NodeChange, [...path, ...(part.guidPath?.guids ?? [])])
}

/**
 * Makes a record name by GUID the variables and styles it names by their keys in a library, in
 * place, and brings its component properties to one form.
 */
export function createBindingNormalizer(
  resources: readonly NodeChange[]
): (record: NodeChange, report?: Report) => void {
  const resolve = createResourceResolver(resources)
  return (record, report) => {
    const sourceId = record.guid ? guidToString(record.guid) : 'unknown'
    for (const [part, path] of partsOf(record)) {
      normalizeComponentPropertyRecords(part)
      for (const [field, reference] of namedIn(part)) {
        if (!reference?.assetRef || reference.guid) continue
        const id = resolve(reference)
        if (id) reference.guid = stringToGuid(id)
        else report?.({ sourceId, field, key: reference.assetRef.key, path: [...path] })
      }
    }
  }
}

/** Copies of records that name all they can by GUID. */
export function resolveDocumentBindingReferences(
  records: readonly NodeChange[],
  report: Report
): NodeChange[] {
  const normalize = createBindingNormalizer(records)
  return records.map((record) => {
    const copy = structuredClone(record)
    normalize(copy, report)
    return copy
  })
}
