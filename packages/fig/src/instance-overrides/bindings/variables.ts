import {
  numericVariableAssignmentScales,
  referencesVariable,
  VARIABLE_BINDING_FIELDS_INVERSE,
  variableConsumptionEntries
} from '#fig/node-change/variable/bindings'
import { linearVariableExpression } from '#fig/node-change/variable/expression'

import type { NodeChange, VariableConsumptionEntry } from '@kalka/kiwi/fig/codec'
import { setInstanceOverride, type SceneNode } from '@kalka/scene-graph'

import type { InstanceOccurrence } from '../occurrence/types'

/** The entries of a record for fields a layer can bind, with the layer's names of the fields. */
function* boundFields(record: NodeChange): Generator<[string, VariableConsumptionEntry]> {
  for (const entry of variableConsumptionEntries(record)) {
    const field = VARIABLE_BINDING_FIELDS_INVERSE[entry.variableField ?? '']
    if (field) yield [field, entry]
  }
}

/** Whether a field is a length, which grows with the instance it is in. */
export function isBoundLength(field: string): boolean {
  return field !== 'opacity' && field !== 'rotation'
}

/** How much larger a layer is than its record says, by the instances it is in. */
export function occurrenceScale({ layoutScale = 1 }: InstanceOccurrence): number {
  return layoutScale
}

/** What values given to an instance's number properties are multiplied by. */
export function occurrenceAssignmentScales(occurrence: InstanceOccurrence): Record<string, number> {
  const isInstance = occurrence.mainComponentId !== null
  return numericVariableAssignmentScales(isInstance ? occurrenceScale(occurrence) : 1)
}

/** Marks what a claim binds, or stops binding, as the instance's own. */
export function recordVariableBindingClaims(
  owner: SceneNode,
  target: SceneNode,
  claim: NodeChange
): void {
  const { id, instanceOverrides } = owner
  for (const [field, { variableData }] of boundFields(claim)) {
    if (variableData && !referencesVariable(variableData.dataType)) continue
    const bound = target.boundVariables[field] ?? null
    setInstanceOverride(instanceOverrides, id, target.id, `boundVariables/${field}`, bound)
    setInstanceOverride(instanceOverrides, id, target.id, 'boundVariables')
  }
}

/**
 * Notes what the variables a record binds are multiplied by, for the layer that takes them. An
 * expression is saved in the units of the enlarged instance, `ownScale` times its component's.
 */
export function declareVariableBindingUnits(
  layer: InstanceOccurrence,
  record: NodeChange,
  ownScale = 1
): void {
  for (const [field, { variableData }] of boundFields(record)) {
    const expression = linearVariableExpression(variableData)
    let scale = expression?.reference ? expression.multiplier : 1
    if (field === 'opacity') scale *= 0.01
    if (variableData?.value?.expressionValue && isBoundLength(field)) scale /= ownScale
    layer.variableBindingScales = { ...layer.variableBindingScales, [field]: scale }
  }
}
