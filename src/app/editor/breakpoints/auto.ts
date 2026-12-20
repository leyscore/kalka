import {
  breakpointsOf,
  createBreakpoint,
  fitBreakpoint,
  responsiveArtboards,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { panelMessages } from '@kalka/vue'

import { executeWithDocumentUndo } from '@/app/automation/execution/editor'
import type { EditorStore } from '@/app/editor/active-store'

import { BREAKPOINT_PRESETS } from './actions'

/**
 * Responsive versions made for the designer: a desktop screen gets its tablet and phone
 * breakpoints beside it, each one still editable on its own. An agent's new screens get them as
 * it finishes them (`src/app/editor/agent-work/finish.ts`); the Design panel adds both in one click.
 */

/** A screen at least this wide is a desktop design, which tablet and phone versions fit under. */
export const DESKTOP_MIN_WIDTH = 1024

/** Space kept between artboards, as `createBreakpoint` keeps. */
const GAP = 120

/** Whether a top-level frame is a desktop screen that has no breakpoints of its own yet. */
export function needsResponsiveVersions(graph: SceneGraph, node: SceneNode): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  return (
    parent?.type === 'CANVAS' &&
    node.type === 'FRAME' &&
    node.visible &&
    !node.responsiveSource &&
    node.width >= DESKTOP_MIN_WIDTH &&
    node.childIds.length > 0 &&
    breakpointsOf(graph, node.id).length === 0
  )
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width + GAP / 2 &&
    b.x < a.x + a.width + GAP / 2 &&
    a.y < b.y + b.height + GAP / 2 &&
    b.y < a.y + a.height + GAP / 2
  )
}

/**
 * Moves a group's new breakpoints, laid out in a row, to the first free place: right of the
 * group, else under the desktop screen, else under everything in its column. Other screens on
 * the page stay where they are.
 */
function placeRow(graph: SceneGraph, primary: SceneNode, row: readonly SceneNode[]): void {
  const pageId = primary.parentId
  if (!pageId || row.length === 0) return
  const own = new Set(row.map((node) => node.id))
  const others = graph.getChildren(pageId).filter((node) => !own.has(node.id) && node.visible)
  const width = row.reduce((sum, node) => sum + node.width, 0) + GAP * (row.length - 1)
  const height = Math.max(...row.map((node) => node.height))
  const group = responsiveArtboards(graph, primary.id).filter((node) => !own.has(node.id))
  const right = Math.max(...group.map((node) => node.x + node.width))
  const below = (box: readonly SceneNode[]) =>
    Math.max(primary.y + primary.height, ...box.map((node) => node.y + node.height)) + GAP
  const column = others.filter(
    (node) => node.x < primary.x + width && primary.x < node.x + node.width
  )
  const beside = { x: right + GAP, y: primary.y }
  const under = { x: primary.x, y: primary.y + primary.height + GAP }
  // Screens side by side keep their versions under each one, so every group reads the same way.
  const rowmates = others.some(
    (node) =>
      !group.some((member) => member.id === node.id) &&
      node.y < primary.y + primary.height &&
      primary.y < node.y + node.height
  )
  const candidates = [
    ...(rowmates ? [under, beside] : [beside, under]),
    { x: primary.x, y: below(column) }
  ]
  const free =
    candidates.find((spot) => !others.some((node) => overlaps({ ...spot, width, height }, node))) ??
    candidates[candidates.length - 1]
  let x = free.x
  for (const node of row) {
    graph.updateNode(node.id, { x, y: free.y })
    x += node.width + GAP
  }
}

/**
 * Adds the tablet and phone breakpoints a desktop screen lacks, for each screen, as one undo step;
 * returns the artboards made. Each breakpoint follows the desktop until it is changed.
 */
export async function addResponsiveVersions(
  store: EditorStore,
  primaryIds: readonly string[]
): Promise<SceneNode[]> {
  const primaries = primaryIds.flatMap((id) => store.graph.getNode(id) ?? [])
  const pageId = primaries[0]?.parentId
  if (!pageId) return []
  const names = panelMessages.get()
  const created: SceneNode[] = []
  await executeWithDocumentUndo(store, pageId, 'Add tablet and phone versions', async () => {
    for (const primary of primaries) {
      if (primary.parentId !== pageId) continue
      const row: SceneNode[] = []
      for (const preset of BREAKPOINT_PRESETS) {
        const exists = breakpointsOf(store.graph, primary.id).some(
          (breakpoint) => breakpoint.width === preset.width
        )
        if (exists || preset.width >= primary.width) continue
        const label = preset.key === 'tablet' ? names.breakpointTablet : names.breakpointPhone
        const artboard = createBreakpoint(
          store.graph,
          primary.id,
          preset.width,
          `${primary.name} ${label}`
        )
        if (!artboard) continue
        store.runLayoutForNode(pageId)
        fitBreakpoint(store.graph, artboard.id, () => store.runLayoutForNode(pageId))
        row.push(artboard)
      }
      // Laid out first, so the place found fits their real heights.
      store.runLayoutForNode(pageId)
      placeRow(store.graph, primary, row)
      created.push(...row)
    }
  })
  if (created.length > 0) {
    await store.loadFontsForNodes(created.map((node) => node.id))
    store.requestRender()
  }
  return created
}
