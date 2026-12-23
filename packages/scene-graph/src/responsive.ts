import { countBy, isEqual, uniq } from 'es-toolkit'

import { cloneNodeProps } from './copy'
import type { SceneGraph } from './index'
import {
  cloneInstanceOverrideState,
  deleteInstanceOverride,
  hasInstanceOverride,
  setInstanceOverride
} from './instance-overrides'
import { INSTANCE_SYNC_FIELDS } from './instances/fields'
import { LayerSizing } from './layout-sizing'
import type { Vector } from './primitives'
import { claimSlotContent, slotScope } from './slots/content'
import { instanceSlotFrames, ownsSlotContent, slotPropertyId } from './slots/frames'
import { isInstance, layersInside } from './tree'
import type { SceneNode } from './types'
import { writtenAtWidth } from './written'

/**
 * Breakpoints: one page design shown at several widths. A top-level frame is the primary
 * artboard; each breakpoint is another top-level frame, narrower, whose layers are copies linked
 * to the primary's by `responsiveSource`. The structure is the primary's everywhere. A copy
 * follows the layer one breakpoint wider, field by field, until it is given a value of its own:
 * desktop changes reach tablet and phone, tablet changes reach phone. Exports write the primary
 * once and each breakpoint as `@media (max-width: …)` rules with what differs.
 */

/** What a breakpoint copy follows from the layer one breakpoint wider. */
export const RESPONSIVE_FIELDS: readonly (keyof SceneNode)[] = uniq<keyof SceneNode>([
  ...INSTANCE_SYNC_FIELDS,
  'x',
  'y',
  'rotation',
  'layoutGrow',
  'layoutAlignSelf',
  'layoutPositioning',
  'horizontalConstraint',
  'verticalConstraint',
  'blendMode',
  'strokeWeight',
  'strokeAlign',
  'dashPattern',
  'cornerSmoothing',
  'italic',
  'lineHeight',
  'lineHeightUnit',
  'letterSpacing',
  'letterSpacingUnit',
  'paragraphSpacing',
  'paragraphIndent',
  'listSpacing',
  'textAlignHorizontal',
  'textAlignVertical',
  'textAutoResize',
  'textCase',
  'textDecoration',
  'maxLines',
  'styleRuns'
])

const RESPONSIVE_FIELD_SET: ReadonlySet<string> = new Set(RESPONSIVE_FIELDS)

/** A breakpoint artboard's own place and size, which its primary never sets. */
const ARTBOARD_OWN_FIELDS: ReadonlySet<string> = new Set(['x', 'y', 'width', 'height', 'name'])

export interface Breakpoint {
  /** The breakpoint's artboard, a top-level frame. */
  root: SceneNode
  width: number
}

/** The artboard a layer sits in; `closest` bounds the walk, so a parent cycle ends it. */
function topLevel(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  return graph.closest(node.id, (current) => {
    if (!current.parentId) return false
    const parent = graph.getNode(current.parentId)
    return !parent || parent.type === 'CANVAS'
  })
}

function isArtboard(graph: SceneGraph, node: SceneNode): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  return parent?.type === 'CANVAS'
}

/** The breakpoint artboards of a primary artboard, widest first. */
export function breakpointsOf(graph: SceneGraph, primaryId: string): Breakpoint[] {
  if (!graph.mayHaveResponsiveCopies(primaryId)) return []
  const primary = graph.getNode(primaryId)
  const page = primary?.parentId ? graph.getNode(primary.parentId) : undefined
  if (!primary || page?.type !== 'CANVAS') return []
  const breakpoints: Breakpoint[] = []
  for (const id of page.childIds) {
    const root = graph.getNode(id)
    if (root?.responsiveSource === primaryId) breakpoints.push({ root, width: root.width })
  }
  return breakpoints.sort((a, b) => b.width - a.width)
}

/** The primary artboard a layer belongs to, through its breakpoint if it is a copy. */
export function responsivePrimaryOf(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const artboard = topLevel(graph, node) ?? (isArtboard(graph, node) ? node : undefined)
  if (!artboard) return undefined
  if (!artboard.responsiveSource) return artboard
  return graph.getNode(artboard.responsiveSource)
}

/** The artboards of a primary's group, widest first: the primary, then its breakpoints. */
export function responsiveArtboards(graph: SceneGraph, primaryId: string): SceneNode[] {
  const primary = graph.getNode(primaryId)
  if (!primary) return []
  return [primary, ...breakpointsOf(graph, primaryId).map((breakpoint) => breakpoint.root)]
}

/** Each primary layer's copy in one breakpoint artboard, by the primary layer's id. */
export function copiesIn(graph: SceneGraph, artboard: SceneNode): Map<string, SceneNode> {
  const copies = new Map<string, SceneNode>()
  const visit = (node: SceneNode) => {
    if (node.responsiveSource) copies.set(node.responsiveSource, node)
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  visit(artboard)
  return copies
}

/** A layer's counterpart in another artboard of its group: the primary's own, or its copy. */
export function counterpartIn(
  graph: SceneGraph,
  node: SceneNode,
  artboard: SceneNode
): SceneNode | undefined {
  const sourceId = node.responsiveSource ?? node.id
  if (artboard.id === sourceId) return artboard
  if (!artboard.responsiveSource) return graph.getNode(sourceId)
  return copiesIn(graph, artboard).get(sourceId)
}

/**
 * A layer and its counterparts in every artboard of its group, the primary's first; just the
 * layer when it is an artboard or outside a group. Deleting a layer deletes all of them.
 */
export function responsiveCounterparts(graph: SceneGraph, node: SceneNode): SceneNode[] {
  if (isArtboard(graph, node)) return [node]
  const primary = responsivePrimaryOf(graph, node)
  if (!primary) return [node]
  const artboards = responsiveArtboards(graph, primary.id)
  if (artboards.length < 2) return [node]
  const found = artboards.flatMap((artboard) => counterpartIn(graph, node, artboard) ?? [])
  return found.some((counterpart) => counterpart.id === node.id) ? found : [node, ...found]
}

/** The artboards of a layer's group around it: the one it is in, and the next wider/narrower. */
function neighbours(graph: SceneGraph, node: SceneNode) {
  const primary = responsivePrimaryOf(graph, node)
  if (!primary) return null
  const artboards = responsiveArtboards(graph, primary.id)
  if (artboards.length < 2) return null
  const own = topLevel(graph, node) ?? node
  const index = artboards.findIndex((artboard) => artboard.id === own.id)
  if (index === -1) return null
  return { artboards, index, own }
}

/** The layer a breakpoint copy follows: its counterpart one breakpoint wider. */
export function responsiveParent(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const around = neighbours(graph, node)
  if (!around || around.index === 0) return undefined
  return counterpartIn(graph, node, around.artboards[around.index - 1])
}

/** The copy that follows a layer: its counterpart one breakpoint narrower. */
export function responsiveChild(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const around = neighbours(graph, node)
  if (!around) return undefined
  const next = around.artboards.at(around.index + 1)
  return next ? counterpartIn(graph, node, next) : undefined
}

/**
 * Whether layout sets a field rather than the designer: a position inside auto layout, a size
 * that fills or hugs. Each breakpoint lays out its own copy, so these never pass between them.
 */
export function isLayoutResult(
  graph: SceneGraph,
  node: SceneNode,
  field: keyof SceneNode
): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (field === 'x' || field === 'y') {
    return (
      parent !== undefined &&
      parent.type !== 'CANVAS' &&
      parent.layoutMode !== 'NONE' &&
      node.layoutPositioning !== 'ABSOLUTE'
    )
  }
  if (field === 'width') return new LayerSizing(node, parent).on('HORIZONTAL') !== 'FIXED'
  if (field === 'height') return new LayerSizing(node, parent).on('VERTICAL') !== 'FIXED'
  return false
}

function followsField(graph: SceneGraph, node: SceneNode, field: string): boolean {
  if (!RESPONSIVE_FIELD_SET.has(field)) return false
  if (node.responsiveSource && isArtboard(graph, node) && ARTBOARD_OWN_FIELDS.has(field))
    return false
  return !isLayoutResult(graph, node, field as keyof SceneNode)
}

/** The fields where a breakpoint copy has a value of its own instead of following. */
export function responsiveOverrides(graph: SceneGraph, node: SceneNode): (keyof SceneNode)[] {
  const parent = responsiveParent(graph, node)
  if (!parent) return []
  return RESPONSIVE_FIELDS.filter(
    (field) => followsField(graph, node, field) && !isEqual(node[field], parent[field])
  )
}

/** Gives a copy back the values it follows, all or only `fields`. */
export function resetResponsiveOverrides(
  graph: SceneGraph,
  nodeId: string,
  fields?: readonly (keyof SceneNode)[]
): void {
  const node = graph.getNode(nodeId)
  const parent = node && responsiveParent(graph, node)
  if (!node || !parent) return
  const changes: Partial<SceneNode> = {}
  for (const field of fields ?? responsiveOverrides(graph, node))
    Object.assign(changes, { [field]: structuredClone(parent[field]) })
  if (Object.keys(changes).length > 0) graph.updateNode(nodeId, changes)
}

/**
 * Passes a change on to the copy one breakpoint narrower, for each field that copy still
 * followed; its own change then reaches the next one. `previous` is what the fields were before.
 */
export function propagateResponsiveChange(
  graph: SceneGraph,
  nodeId: string,
  changes: Partial<SceneNode>,
  previous: Partial<SceneNode>
): void {
  const node = graph.getNode(nodeId)
  if (!node) return
  const child = responsiveChild(graph, node)
  if (!child) return
  const next: Partial<SceneNode> = {}
  for (const field of Object.keys(changes) as (keyof SceneNode)[]) {
    if (!(field in previous) || !followsField(graph, child, field)) continue
    if (!isEqual(child[field], previous[field])) continue
    Object.assign(next, { [field]: structuredClone(changes[field]) })
  }
  if (Object.keys(next).length > 0) graph.updateNode(child.id, next)
}

/**
 * Passes what an instance notes as its own changes on to its copy one breakpoint narrower, where
 * the two show the same value. The copy would else go back to its component's, at the next change
 * of it or once a `.fig` file is opened again.
 */
export function propagateInstanceOverrides(graph: SceneGraph, instance: SceneNode): void {
  const copy = isInstance(instance) ? responsiveChild(graph, instance) : undefined
  const artboard = topLevel(graph, instance)
  if (!copy || !isInstance(copy) || !artboard) return
  const copied = artboard.responsiveSource ? copiesIn(graph, artboard) : undefined
  const state = cloneInstanceOverrideState(copy.instanceOverrides)
  let isChanged = false
  for (const layer of [copy, ...layersInside(graph, copy)]) {
    const sourceId = layer.responsiveSource ?? ''
    const followed = copied ? copied.get(sourceId) : graph.getNode(sourceId)
    if (!followed) continue
    for (const field of RESPONSIVE_FIELDS) {
      const isNoted = hasInstanceOverride(
        instance.instanceOverrides,
        instance.id,
        followed.id,
        field
      )
      if (isNoted === hasInstanceOverride(state, copy.id, layer.id, field)) continue
      if (!isEqual(layer[field], followed[field])) continue
      if (isNoted) setInstanceOverride(state, copy.id, layer.id, field)
      else deleteInstanceOverride(state, copy.id, layer.id, field)
      isChanged = true
    }
  }
  if (isChanged) graph.updateNode(copy.id, { instanceOverrides: state })
}

/**
 * Passes a slot an instance took over on to its copy one breakpoint narrower, which would else
 * still get what the component is given there.
 */
export function propagateSlotClaims(graph: SceneGraph, instance: SceneNode): void {
  const copy = isInstance(instance) ? responsiveChild(graph, instance) : undefined
  if (!copy || !isInstance(copy)) return
  const owned = new Set(
    instanceSlotFrames(graph, instance)
      .filter((frame) => ownsSlotContent(graph, frame))
      .map(slotPropertyId)
  )
  for (const frame of instanceSlotFrames(graph, copy)) {
    const scope = slotScope(graph, frame.id)
    if (scope.kind === 'slot' && owned.has(scope.propertyId)) claimSlotContent(graph, scope)
  }
}

function linkCopies(graph: SceneGraph, copy: SceneNode, source: SceneNode): void {
  graph.updateNode(copy.id, { responsiveSource: source.id })
  copy.childIds.forEach((childId, index) => {
    const child = graph.getNode(childId)
    const sourceChild = graph.getNode(source.childIds[index] ?? '')
    if (child && sourceChild) linkCopies(graph, child, sourceChild)
  })
}

/**
 * Readies changing which layers these hold to match another artboard. An instance has the layers
 * of its component, so nothing is changed there, but in its slots, which it takes over first.
 */
export function readyToRestructure(graph: SceneGraph, parentIds: readonly string[]): boolean {
  const scopes = parentIds.map((id) => slotScope(graph, id))
  if (scopes.some(({ kind }) => kind === 'locked')) return false
  for (const scope of scopes) if (scope.kind === 'slot') claimSlotContent(graph, scope)
  return true
}

/** Whether a layer's children are there because a component has them. */
export function followsComponent(graph: SceneGraph, parentId: string): boolean {
  const scope = slotScope(graph, parentId)
  if (scope.kind === 'slot') return !ownsSlotContent(graph, scope.frame, scope.propertyId)
  return scope.kind === 'locked'
}

/** Lays a breakpoint artboard to the right of its group, past the last one. */
function placement(graph: SceneGraph, primary: SceneNode): Vector {
  const right = Math.max(
    ...responsiveArtboards(graph, primary.id).map((artboard) => artboard.x + artboard.width)
  )
  return { x: right + 120, y: primary.y }
}

/**
 * Adds a breakpoint to a primary artboard: a copy of it at `width`, whose layers follow the
 * primary's (or the next wider breakpoint's) until they are given values of their own.
 */
export function createBreakpoint(
  graph: SceneGraph,
  primaryId: string,
  width: number,
  name: string
): SceneNode | undefined {
  const primary = graph.getNode(primaryId)
  if (!primary?.parentId || !isArtboard(graph, primary) || primary.responsiveSource)
    return undefined
  const wider = responsiveArtboards(graph, primaryId).findLast((artboard) => artboard.width > width)
  if (!wider) return undefined
  const { x, y } = placement(graph, primary)
  // A copy of the next wider artboard starts from what that width already shows.
  const clone = graph.cloneTree(wider.id, primary.parentId, {
    name,
    x,
    y,
    width,
    ...(wider.written && { written: writtenAtWidth(wider.written, wider.writtenElement, width) })
  })
  if (!clone) return undefined
  linkCopies(graph, clone, primary)
  graph.updateNode(clone.id, { responsiveSource: primary.id })
  return graph.getNode(clone.id)
}

/**
 * Puts a layer under a parent at `index`, where it is on the page if the parent is another one.
 * True when auto layout gave it its position until then, which says nothing of where it goes.
 */
export function placeLayer(
  graph: SceneGraph,
  layer: SceneNode,
  parentId: string,
  index: number
): boolean {
  if (!layer.parentId || !readyToRestructure(graph, [layer.parentId, parentId])) return false
  const wasLaidOut = isLayoutResult(graph, layer, 'x')
  graph.reparentNode(layer.id, parentId)
  graph.insertChildAt(layer.id, parentId, index)
  return wasLaidOut && !isLayoutResult(graph, layer, 'x')
}

/**
 * Moves a copy where its source went. It stays where it is on the page, but for a position that
 * auto layout gave it, or that it already took from the source.
 */
function followPlace(
  graph: SceneGraph,
  copy: SceneNode,
  source: SceneNode,
  parentId: string,
  index: number
): void {
  const { x, y } = source
  const hasPlace = copy.x === x && copy.y === y
  if (placeLayer(graph, copy, parentId, index) || hasPlace) graph.updateNode(copy.id, { x, y })
}

/**
 * Whether `parentId` is a layer's counterpart in another artboard, or inside it. The layer can't
 * go there: that counterpart is the same layer, so it would be put inside itself.
 */
export function isInCounterpart(graph: SceneGraph, nodeId: string, parentId: string): boolean {
  const sourceId = graph.getNode(nodeId)?.responsiveSource ?? nodeId
  const isSame = ({ id, responsiveSource }: SceneNode) => (responsiveSource ?? id) === sourceId
  return graph.closest(parentId, isSame) !== undefined
}

/**
 * A copy moved out of its breakpoint leaves every artboard of the group, as a deleted one does,
 * and is a new layer where it goes. `from` is the layer it was in. True when it did leave.
 */
export function leaveBreakpoint(graph: SceneGraph, copy: SceneNode, from: string | null): boolean {
  const previous = from ? graph.getNode(from) : undefined
  // An artboard keeps its link, to be a breakpoint again when it is back on the page.
  if (!previous || previous.type === 'CANVAS') return false
  const artboard = isArtboard(graph, previous) ? previous : topLevel(graph, previous)
  if (!artboard?.responsiveSource || graph.isDescendant(copy.id, artboard.id)) return false
  const source = graph.getNode(copy.responsiveSource ?? '')
  for (const layer of [copy, ...layersInside(graph, copy)])
    if (layer.responsiveSource) graph.updateNode(layer.id, { responsiveSource: null })
  if (source?.parentId && readyToRestructure(graph, [source.parentId])) graph.deleteNode(source.id)
  return true
}

/** A copy of a layer under `parentId` without what is in it. */
function cloneAlone(graph: SceneGraph, source: SceneNode, parentId: string): SceneNode {
  const fields = cloneNodeProps(source, null)
  return graph.createNode(source.type, parentId, {
    ...fields,
    source: { ...source.source, id: null, orderKey: null }
  })
}

/**
 * Clones a primary layer into an artboard of its group, linked to it, at `index`. One put around
 * layers that have their `copies` there already, such as a new group, comes empty, for these.
 */
function mirrorInto(
  graph: SceneGraph,
  source: SceneNode,
  parent: SceneNode,
  index: number,
  copies: ReadonlyMap<string, SceneNode>
): SceneNode | undefined {
  if (!readyToRestructure(graph, [parent.id])) return undefined
  const isAround =
    !isInstance(source) && layersInside(graph, source).some(({ id }) => copies.has(id))
  const clone = isAround
    ? cloneAlone(graph, source, parent.id)
    : graph.cloneTree(source.id, parent.id)
  if (!clone) return undefined
  linkCopies(graph, clone, source)
  graph.insertChildAt(clone.id, parent.id, index)
  return isAround ? clone : undefined
}

/** Fits a new layer around the ones it takes from the layer it is in. */
function fitAround(graph: SceneGraph, layer: SceneNode, inside: readonly SceneNode[]): void {
  const taken = inside.filter(({ parentId }) => parentId === layer.parentId)
  if (taken.length === 0) return
  const x = Math.min(...taken.map((child) => child.x))
  const y = Math.min(...taken.map((child) => child.y))
  const width = Math.max(...taken.map((child) => child.x + child.width)) - x
  const height = Math.max(...taken.map((child) => child.y + child.height)) - y
  graph.updateNode(layer.id, { x, y, width, height })
}

/**
 * A layer added inside a breakpoint becomes part of the shared structure: the primary gets a
 * copy of it, in the matching place, and the layer is linked to that copy. One put around layers
 * the primary has, those with a source in `moved`, is put around these there too.
 */
function promote(
  graph: SceneGraph,
  primary: SceneNode,
  node: SceneNode,
  moved: ReadonlySet<string>
): void {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (!parent) return
  const target = parent.responsiveSource ? graph.getNode(parent.responsiveSource) : undefined
  const inPrimary =
    target && (target.id === primary.id || topLevel(graph, target)?.id === primary.id)
  if (!target || !inPrimary || !readyToRestructure(graph, [target.id])) return
  const isMoved = ({ responsiveSource }: SceneNode) =>
    responsiveSource !== null && moved.has(responsiveSource)
  const isAround = !isInstance(node) && layersInside(graph, node).some(isMoved)
  const clone = isAround ? cloneAlone(graph, node, target.id) : graph.cloneTree(node.id, target.id)
  if (!clone) return
  const inside = isAround ? graph.getChildren(node.id).filter(isMoved) : []
  const sources = inside.flatMap(
    ({ responsiveSource }) => graph.getNode(responsiveSource ?? '') ?? []
  )
  fitAround(graph, clone, sources)
  graph.insertChildAt(clone.id, target.id, parent.childIds.indexOf(node.id))
  // The primary's clone is the source; the layer made in the breakpoint links to it.
  for (const layer of [clone, ...layersInside(graph, clone)])
    graph.updateNode(layer.id, { responsiveSource: null })
  if (isAround) graph.updateNode(node.id, { responsiveSource: clone.id })
  else linkCopies(graph, node, clone)
  for (const [index, source] of sources.entries()) placeLayer(graph, source, clone.id, index)
}

/**
 * A layer a component gave to an instance in a breakpoint: the primary's instance was given its
 * own, which it is linked to when there is one.
 */
function linkGiven(graph: SceneGraph, layer: SceneNode, parent: SceneNode): void {
  const { componentId } = layer
  if (!componentId || !parent.responsiveSource) return
  const given = graph
    .getChildren(parent.responsiveSource)
    .find((child) => child.componentId === componentId)
  if (given) linkCopies(graph, layer, given)
}

/** The primary layers with a single copy in a breakpoint, which is then the same layer, moved or not. */
function sourcesCopiedOnce(graph: SceneGraph, artboard: SceneNode): Set<string> {
  const counts = countBy(
    layersInside(graph, artboard),
    ({ responsiveSource }) => responsiveSource ?? ''
  )
  return new Set(
    Object.keys(counts).filter(
      (id) => counts[id] === 1 && graph.isDescendant(id, artboard.responsiveSource ?? '')
    )
  )
}

/**
 * Brings each breakpoint's structure in line with the primary's: layers added in a breakpoint
 * join the primary, copies whose source is gone go, missing copies are made, and children take
 * the primary's order. Changes that are already in line touch nothing, so it can run after any
 * edit, undo included.
 */
export function reconcileBreakpoints(graph: SceneGraph, primaryId: string): void {
  const primary = graph.getNode(primaryId)
  if (!primary) return
  for (const { root } of breakpointsOf(graph, primaryId)) {
    const moved = sourcesCopiedOnce(graph, root)
    // A layer without a source, or a second copy of one (a duplicate made in the breakpoint),
    // is new to the structure.
    const seen = new Set<string>()
    const promoteNew = (node: SceneNode) => {
      for (const child of graph.getChildren(node.id)) {
        const { responsiveSource } = child
        if (!responsiveSource || seen.has(responsiveSource)) {
          if (followsComponent(graph, node.id)) linkGiven(graph, child, node)
          else promote(graph, primary, child, moved)
        }
        const link = graph.getNode(child.id)?.responsiveSource
        if (!link) continue
        seen.add(link)
        promoteNew(child)
      }
    }
    promoteNew(root)
  }
  for (const { root } of breakpointsOf(graph, primaryId)) {
    const align = (source: SceneNode, copy: SceneNode) => {
      const current = copiesIn(graph, root)
      source.childIds.forEach((childId, index) => {
        const sourceChild = graph.getNode(childId)
        if (!sourceChild) return
        const childCopy =
          current.get(childId) ?? mirrorInto(graph, sourceChild, copy, index, current)
        if (!childCopy) return
        if (childCopy.parentId !== copy.id || copy.childIds[index] !== childCopy.id)
          followPlace(graph, childCopy, sourceChild, copy.id, index)
        align(sourceChild, childCopy)
      })
    }
    align(primary, root)
    // Once the others are in place, as a group that is gone may have held some of them.
    for (const [sourceId, copy] of copiesIn(graph, root)) {
      const source = graph.getNode(sourceId)
      const inGroup =
        source && (source.id === primaryId || topLevel(graph, source)?.id === primaryId)
      if (inGroup || copy.id === root.id || !copy.parentId || !graph.hasNode(copy.id)) continue
      if (readyToRestructure(graph, [copy.parentId])) graph.deleteNode(copy.id)
      else graph.updateNode(copy.id, { responsiveSource: null })
    }
  }
}

/** The primary artboards on a page that have breakpoints. */
export function responsivePrimaries(graph: SceneGraph, pageId: string): SceneNode[] {
  const children = graph.getChildren(pageId)
  const ids = new Set(children.flatMap((node) => node.responsiveSource ?? []))
  return children.filter((node) => ids.has(node.id))
}
