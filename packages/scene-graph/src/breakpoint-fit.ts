import type { SceneGraph } from './index'
import { layoutSizingUpdates } from './layout-sizing'
import type { SceneNode } from './types'

/**
 * A first fit for a breakpoint made from a wider design, as a designer would start one: large
 * type and wide padding scale down, a layer wider than the room it has fills it, a row of cards
 * stacks into a column and other rows wrap. Every change is a value of the breakpoint's own, so
 * the wider design keeps its values and the export writes them as `@media` rules.
 */

/** Below this width a breakpoint is a phone; up to it a tablet. */
const PHONE_MAX_WIDTH = 600

/** Type larger than this scales down. */
const LARGE_TYPE = 32

interface Fit {
  typeScale: number
  minType: number
  maxPadding: number
  maxGap: number
}

const PHONE: Fit = { typeScale: 0.62, minType: 28, maxPadding: 24, maxGap: 32 }
const TABLET: Fit = { typeScale: 0.8, minType: 32, maxPadding: 40, maxGap: 48 }

/** Passes of fitting and laying out: each can show overflow the one before made room to see. */
const PASSES = 3

const PADDINGS = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const

function descendants(graph: SceneGraph, rootId: string): SceneNode[] {
  const found: SceneNode[] = []
  const visit = (id: string) => {
    for (const child of graph.getChildren(id)) {
      found.push(child)
      visit(child.id)
    }
  }
  visit(rootId)
  return found
}

/** Smaller type and tighter spacing, once, before anything is measured. */
function scaleDown(graph: SceneGraph, nodes: readonly SceneNode[], fit: Fit): void {
  for (const node of nodes) {
    const changes: Partial<SceneNode> = {}
    if (node.type === 'TEXT' && node.fontSize > LARGE_TYPE) {
      const size = Math.max(fit.minType, Math.round(node.fontSize * fit.typeScale))
      changes.fontSize = size
      if (node.lineHeightUnit === 'PIXELS' && node.lineHeight !== null)
        changes.lineHeight = Math.round((node.lineHeight * size) / node.fontSize)
    }
    if (node.layoutMode !== 'NONE') {
      for (const side of PADDINGS) if (node[side] > fit.maxPadding) changes[side] = fit.maxPadding
      if (node.itemSpacing > fit.maxGap) changes.itemSpacing = fit.maxGap
    }
    if (Object.keys(changes).length > 0) graph.updateNode(node.id, changes)
  }
}

/** The width a layer has inside its parent's padding. */
function room(parent: SceneNode): number {
  return parent.width - parent.paddingLeft - parent.paddingRight
}

/** Whether a row's children need more width than it has. */
function overflows(graph: SceneGraph, row: SceneNode): boolean {
  const children = graph.getChildren(row.id).filter((child) => child.visible)
  if (children.length === 0) return false
  const needed =
    children.reduce((sum, child) => sum + child.width, 0) + row.itemSpacing * (children.length - 1)
  return needed > room(row) + 1
}

/** The narrowest a card sharing a row's width stays readable. */
const MIN_SHARED_WIDTH = 200

/** Whether a row overflows, or squeezes cards that share its width below a readable width. */
function cramped(graph: SceneGraph, row: SceneNode): boolean {
  if (overflows(graph, row)) return true
  const children = graph.getChildren(row.id).filter((child) => child.visible)
  return (
    children.length > 1 &&
    children.every((child) => child.layoutGrow > 0) &&
    children.some((child) => child.width < MIN_SHARED_WIDTH)
  )
}

/** A row of cards that share its width stacks into a column, each card as wide as the column. */
function stack(graph: SceneGraph, row: SceneNode): void {
  graph.updateNode(row.id, {
    layoutMode: 'VERTICAL',
    layoutWrap: 'NO_WRAP',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED'
  })
  for (const child of graph.getChildren(row.id))
    graph.updateNode(child.id, { layoutGrow: 0, layoutAlignSelf: 'STRETCH' })
}

/** A row of short texts side by side, such as a navigation bar's links. */
function isLinkRow(graph: SceneGraph, node: SceneNode): boolean {
  if (!node.visible || node.layoutMode !== 'HORIZONTAL') return false
  const children = graph.getChildren(node.id)
  return (
    children.length >= 2 &&
    children.every((child) => child.type === 'TEXT' && child.text.trim().split(/\s+/).length <= 3)
  )
}

function fill(graph: SceneGraph, node: SceneNode): void {
  const changes = layoutSizingUpdates(graph, node, 'HORIZONTAL', 'FILL')
  if (Object.keys(changes).length > 0) graph.updateNode(node.id, changes)
}

/**
 * Rows first: a phone's navigation drops its links, cards that share a row stack, other rows
 * wrap. Returns whether anything changed.
 */
function fitRows(graph: SceneGraph, rootId: string, phone: boolean): boolean {
  let changed = false
  for (const node of descendants(graph, rootId)) {
    if (!node.visible || node.layoutMode !== 'HORIZONTAL' || node.layoutWrap === 'WRAP') continue
    if (!cramped(graph, node)) continue
    const children = graph.getChildren(node.id)
    // A phone's navigation bar keeps its logo and its button; its row of links goes.
    const links = phone ? children.find((child) => isLinkRow(graph, child)) : undefined
    const shared = children.length > 1 && children.every((child) => child.layoutGrow > 0)
    if (links) graph.updateNode(links.id, { visible: false })
    else if (shared || phone) stack(graph, node)
    else graph.updateNode(node.id, { layoutWrap: 'WRAP', counterAxisSpacing: node.itemSpacing })
    changed = true
  }
  return changed
}

/** Then layers wider than the room they have: they fill it. Returns whether anything changed. */
function fitWidths(graph: SceneGraph, rootId: string): boolean {
  let changed = false
  for (const node of descendants(graph, rootId)) {
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    if (!parent || !node.visible || node.layoutPositioning === 'ABSOLUTE') continue
    if (node.width <= room(parent) + 1) continue
    if (parent.layoutMode === 'VERTICAL') fill(graph, node)
    else if (parent.layoutMode === 'HORIZONTAL')
      graph.updateNode(node.id, {
        width: Math.max(1, Math.floor(room(parent))),
        ...(node.type === 'TEXT' ? { textAutoResize: 'HEIGHT' as const } : {})
      })
    else continue
    changed = true
  }
  return changed
}

/**
 * Fits a breakpoint artboard to its width. `relayout` lays the page out again, so each pass
 * measures what the one before changed.
 */
export function fitBreakpoint(graph: SceneGraph, rootId: string, relayout: () => void): void {
  const root = graph.getNode(rootId)
  if (!root) return
  const phone = root.width < PHONE_MAX_WIDTH
  scaleDown(graph, [root, ...descendants(graph, rootId)], phone ? PHONE : TABLET)
  relayout()
  for (let pass = 0; pass < PASSES; pass++) {
    if (!fitRows(graph, rootId, phone)) break
    relayout()
  }
  for (let pass = 0; pass < PASSES; pass++) {
    if (!fitWidths(graph, rootId)) break
    relayout()
  }
}
