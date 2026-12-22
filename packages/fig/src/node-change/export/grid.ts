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

/**
 * The ids a grid's tracks are written with: an imported grid keeps the ids its file gave its
 * tracks while their number holds, so unedited children's anchors still name them; others get
 * ids minted once per grid and axis, which the grid and its children share.
 */
function trackGuids(session: ExportSession, grid: SceneNode, axis: Axis): GUID[] {
  const tracks = axis === 'columns' ? grid.gridTemplateColumns : grid.gridTemplateRows
  const raw = gridTrackIds(
    readEffectiveFigmaRawField(grid, axis === 'columns' ? 'gridColumns' : 'gridRows')
  )
  return tracks.map((_, index) => {
    const imported = raw.length === tracks.length ? raw[index] : undefined
    return session.propertyGuid(imported ?? `grid-track:${grid.id}:${axis}:${index}`)
  })
}

function trackFields(session: ExportSession, grid: SceneNode, axis: Axis) {
  const tracks = axis === 'columns' ? grid.gridTemplateColumns : grid.gridTemplateRows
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
