import { mergeVariableConsumptionMaps } from '#fig/node-change/variable/bindings'
import { omit } from 'es-toolkit/object'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import { namesOfComponent, readOverrideKey } from '../addresses'
import type { ComponentChoice } from '../component-choice'
import { UNINHERITED_COMPONENT_FIELDS } from '../fields'
import type { BoundRecord } from '../record'
import type { SourceIndex } from '../source-index'
import { assignedSlotContent, type ComponentPropAssignment } from '../types'
import type { InstanceOccurrence } from './types'

/** What a layer holds: its component's expansion for an instance, else its own layers. */
export interface Contents {
  component: InstanceOccurrence | null
  children: InstanceOccurrence[]
  /** There is no component to show, so that only the instance itself can be changed. */
  isEmptyInstance?: true
}

/** The record of a layer over the look of the component it shows. */
function shownProperties(
  record: NodeChange,
  component: GUID | undefined,
  look: NodeChange | undefined
): NodeChange {
  const properties: NodeChange = {
    ...(look && omit(look, UNINHERITED_COMPONENT_FIELDS)),
    ...record,
    ...mergeVariableConsumptionMaps(look ?? {}, record)
  }
  if (component && record.symbolData)
    properties.symbolData = { ...record.symbolData, symbolID: component }
  return properties
}

/** Whether an assignment fills a slot with a frame that is gone, which leaves it as it was. */
function fillsWithNothing(
  { sources }: SourceIndex,
  { varValue }: ComponentPropAssignment
): boolean {
  const content = assignedSlotContent(varValue?.value)
  return content !== undefined && !sources.has(guidToString(content))
}

/** The name that instances of a layer take: a variant's is its set's. */
function nameForInstances({ sources }: SourceIndex, saved: NodeChange, name?: string) {
  const parent = saved.parentIndex?.guid
  const set = parent && saved.type !== 'INSTANCE' ? sources.get(guidToString(parent)) : undefined
  return set?.isStateGroup === true ? set.name : name
}

export function createOccurrence(
  index: SourceIndex,
  id: string,
  { saved, record, claims, slotContentId }: BoundRecord,
  { component: shown, replaced, groups }: ComponentChoice,
  { component, children }: Contents
): InstanceOccurrence {
  const properties = shownProperties(record, shown, component?.properties)
  if (record.type === 'INSTANCE')
    properties.componentPropAssignments = groups
      .flatMap(({ assignments }) => assignments)
      .filter((assignment) => !fillsWithNothing(index, assignment))
  // A component that is itself an instance may have been named; a definition's name is no claim.
  const isNamed =
    component?.hasOwnName === true && index.sources.get(component.sourceId)?.type === 'INSTANCE'
  if (component && replaced.length > 0 && !isNamed)
    properties.name = component.defaultInstanceName ?? component.properties.name
  const sourceComponentId = saved.symbolData?.symbolID
  return {
    sourceId: id,
    overrideKey: readOverrideKey(record),
    properties,
    children,
    mainComponentId: component && (component.mainComponentId ?? component.sourceId),
    mainComponentOverrideKey: component?.mainComponentOverrideKey ?? component?.overrideKey,
    sourceComponentId,
    sourceComponentOverrideKey: namesOfComponent(index, sourceComponentId).at(1),
    propertyClaims: structuredClone(component?.propertyClaims ?? []),
    bindingClaims: claims,
    hasOwnName: isNamed,
    defaultInstanceName: nameForInstances(index, saved, properties.name),
    variableBindingScales: { ...component?.variableBindingScales },
    ...(slotContentId && { slotContentId })
  }
}
