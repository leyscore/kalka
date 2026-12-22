import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../index'
import { createDefaultNode } from '../node-defaults'
import type { SceneNode } from '../types'
import { prepareNodeTransfer } from './layers'
import { usedIds, type GraphTransferPlan } from './plan'
import {
  definedPropertyTypes,
  definedStyleId,
  unchangedIds,
  unchangedVariableReferences,
  type NodeTransferReferences
} from './references'
import { prepareVariableTransfer } from './variables'

/** The fields that say where a layer is, which the plan gives apart from the others. */
const PLACE_FIELDS = ['id', 'parentId', 'childIds'] as const

/** Refuses ids that the document uses, or that the plan gives twice. */
function checkIds(target: SceneGraph, { collections, variables, nodes }: GraphTransferPlan): void {
  const used = usedIds(target)
  for (const { id } of [...collections, ...variables, ...nodes]) {
    if (used.has(id)) throw new Error(`Transfer identity collision ${id}`)
    used.add(id)
  }
}

function checkModes({ activeModes, collections, nodes }: GraphTransferPlan): void {
  const modes = new Map(
    collections.map(({ id, modes: own }) => [id, new Set(own.map(({ modeId }) => modeId))])
  )
  for (const [collection, mode] of activeModes) {
    if (!modes.get(collection)?.has(mode))
      throw new Error(`Invalid transferred active mode ${collection}:${mode}`)
  }
  for (const { id, props } of nodes) {
    for (const [collection, mode] of Object.entries(props.variableModes ?? {}))
      if (!modes.get(collection)?.has(mode)) throw new Error(`Invalid node variable mode ${id}`)
  }
}

/**
 * Refuses layers out of place: only the roots go in what the document already has, and what they
 * need goes in hidden pages.
 */
function checkPlaces(target: SceneGraph, plan: GraphTransferPlan): void {
  const pages = new Set(plan.dependencyPageIds)
  const roots = new Set([...pages, ...plan.rootIds])
  if (roots.size !== plan.rootIds.length + plan.dependencyPageIds.length)
    throw new Error('Repeated transfer root')

  const placed = new Set<string>()
  for (const { id, type, parentId, props } of plan.nodes) {
    if (PLACE_FIELDS.some((field) => field in props))
      throw new Error('Transfer props cannot override hierarchy identity')
    const isInPlan = placed.has(parentId)
    if (!isInPlan && !target.hasNode(parentId))
      throw new Error(`Missing transfer parent ${parentId}`)
    if (isInPlan === roots.has(id)) throw new Error(`Invalid transfer root topology ${id}`)
    const isHiddenPage = type === 'CANVAS' && props.internalOnly && parentId === target.rootId
    if (pages.has(id) && !isHiddenPage) throw new Error(`Invalid transfer dependency page ${id}`)
    placed.add(id)
  }
  for (const id of roots) if (!placed.has(id)) throw new Error(`Missing transfer root ${id}`)
}

/** Refuses references to what is not in the plan, by preparing the plan's own layers again. */
function checkReferences(plan: GraphTransferPlan): void {
  const layers: SceneNode[] = plan.nodes.map(({ id, type, props }) =>
    createDefaultNode(() => id, type, props)
  )
  const propertyTypes = definedPropertyTypes(layers)
  const styleIds = layers.map(definedStyleId).filter((id) => id !== null)
  const references: NodeTransferReferences = {
    nodes: unchangedIds(layers.map(({ id }) => id)),
    styles: unchangedIds(styleIds),
    properties: unchangedIds(propertyTypes.keys()),
    propertyTypes,
    ...unchangedVariableReferences(plan.variables, plan.collections)
  }
  prepareVariableTransfer(plan.variables, plan.collections, references)
  for (const layer of layers) prepareNodeTransfer(layer, references)
}

/**
 * Throws if a plan can't be carried out in the document as it is now. Both can have changed since
 * the plan was made.
 */
export function checkGraphTransfer(target: SceneGraph, plan: GraphTransferPlan): void {
  checkReferences(plan)
  checkIds(target, plan)
  checkModes(plan)
  checkPlaces(target, plan)
  for (const [hash, bytes] of plan.images) {
    const existing = target.images.get(hash)
    if (existing && !isEqual(existing, bytes)) throw new Error(`Transfer image collision ${hash}`)
  }
}
