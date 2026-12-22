import { readEffectiveFigmaRawField } from '#fig/source-metadata'

import type { GridChildAlign, GridTrack, SceneNode } from '@kalka/scene-graph'
import { fractionalPosition } from '@kalka/scene-graph/order-keys'
import type { GUID } from '@kalka/scene-graph/primitives'

import { gridTrackIds } from '../grid'
import type { LayerDraft } from './draft'
import type { ExportSession } from './session'

type Axis = 'columns' | 'rows'

/** Figma's sizing of one track: a flexible share, a fixed size, or the size of its content. */
function trackSizing(track: GridTrack): { type: string; value: number } {
  if (track.sizing === 'FIXED') return { type: 'FIXED', value: track.value }
  if (track.sizing === 'AUTO') return { type: 'HUG', value: 0 }
  return { type: 'FLEX', value: track.value > 0 ? track.value : 1 }
}

function trackSize(track: GridTrack) {
  const sizing = trackSizing(track)
  return { minSizing: sizing, maxSizing: sizing }
}

/** The component's grid a copy of it in an instance shows, whose tracks its cells are named after. */
function originalGrid({ graph }: ExportSession, grid: SceneNode): SceneNode {
  let original = grid
  const followed = new Set<string>()
  while (original.componentId && !followed.has(original.id)) {
    followed.add(original.id)
    const source = graph.getNode(original.componentId)
    if (source?.layoutMode !== 'GRID') break
    original = source
  }
  return original
}

function tracksOf(grid: SceneNode, axis: Axis): GridTrack[] {
  return axis === 'columns' ? grid.gridTemplateColumns : grid.gridTemplateRows
}

function savedTrackIds(grid: SceneNode, axis: Axis): string[] {
  const ids = gridTrackIds(
    readEffectiveFigmaRawField(grid, axis === 'columns' ? 'gridColumns' : 'gridRows')
  )
  return ids.length === tracksOf(grid, axis).length ? ids : []
}

/**
 * The ids a grid's tracks are written with: an imported grid keeps the ids its file gave its
 * tracks while their number holds, so unedited children's anchors still name them; others get
 * ids minted once per grid and axis, which the grid and its children share. A grid in an instance
 * names its tracks as its component does, since its children's anchors come from there.
 */
function trackGuids(session: ExportSession, grid: SceneNode, axis: Axis): GUID[] {
  const original = originalGrid(session, grid)
  const own = savedTrackIds(grid, axis)
  const saved = own.length > 0 ? own : savedTrackIds(original, axis)
  return tracksOf(grid, axis).map((_, index) =>
    session.propertyGuid(saved.at(index) ?? `grid-track:${original.id}:${axis}:${index}`)
  )
}

function trackFields(session: ExportSession, grid: SceneNode, axis: Axis) {
  const tracks = tracksOf(grid, axis)
  const ids = trackGuids(session, grid, axis)
  return {
    positions: {
      entries: ids.map((id, index) => ({ id, position: fractionalPosition(index) }))
    },
    sizes: {
      entries: ids.map((id, index) => ({ id, trackSize: trackSize(tracks[index]) }))
    }
  }
}

function kiwiGridChildAlign(align: GridChildAlign | SceneNode['layoutAlignSelf']): string {
  return align === 'MIN' || align === 'CENTER' || align === 'MAX' ? align : 'AUTO'
}

/**
 * Writes a grid frame's tracks and gaps, and a grid child's cell, span and alignment, the way
 * Figma's grid auto layout saves them (`gridColumns`, `gridColumnsSizing`, `gridColumnAnchor`).
 * Fields written here take precedence over the imported record's raw ones.
 */
export function writeGridLayout({ session, node, record }: LayerDraft): void {
  if (node.layoutMode === 'GRID') {
    record.stackMode = 'GRID'
    const columns = trackFields(session, node, 'columns')
    const rows = trackFields(session, node, 'rows')
    record.gridColumns = columns.positions
    record.gridColumnsSizing = columns.sizes
    record.gridRows = rows.positions
    record.gridRowsSizing = rows.sizes
    record.gridColumnGap = node.gridColumnGap
    record.gridRowGap = node.gridRowGap
  }

  const parent = node.parentId ? session.graph.getNode(node.parentId) : undefined
  if (parent?.layoutMode !== 'GRID' || node.layoutPositioning === 'ABSOLUTE') return
  record.gridChildHorizontalAlign = kiwiGridChildAlign(node.gridChildHorizontalAlign)
  record.gridChildVerticalAlign = kiwiGridChildAlign(node.layoutAlignSelf)
  const place = node.gridPosition
  if (!place) return
  const columns = trackGuids(session, parent, 'columns')
  const rows = trackGuids(session, parent, 'rows')
  const column = columns[place.column - 1] as GUID | undefined
  const row = rows[place.row - 1] as GUID | undefined
  if (column) record.gridColumnAnchor = column
  if (row) record.gridRowAnchor = row
  record.gridColumnSpan = Math.max(1, place.columnSpan)
  record.gridRowSpan = Math.max(1, place.rowSpan)
}
