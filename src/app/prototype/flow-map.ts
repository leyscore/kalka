import { groupBy, sortBy, uniqBy } from 'es-toolkit'
import { ref } from 'vue'

import type { FlowMap, FlowMapLink, FlowMapScreen } from '@kalka/scene-graph'

/** The flow map dialog: the page's screens and where each one leads, opened from the Prototype tab. */
export const flowMapDialog = {
  open: ref(false)
}

export function openFlowMap(): void {
  flowMapDialog.open.value = true
}

/** The screens as many clicks away from the start; null for those nothing leads to yet. */
export interface FlowMapColumn {
  depth: number | null
  screens: FlowMapScreen[]
}

/** The map's columns, left to right: the start, one click away, two, and last the unreached. */
export function flowMapColumns({ screens }: FlowMap): FlowMapColumn[] {
  const columns = Object.values(groupBy(screens, ({ depth }) => depth ?? Infinity)).map(
    (column) => ({ depth: column[0].depth, screens: column })
  )
  return sortBy(columns, [({ depth }) => depth ?? Infinity])
}

/** Where a screen's arrows start and end, in the map's own pixels. */
export interface FlowMapAnchor {
  left: number
  right: number
  y: number
}

/** An arrow of the flow map: a path in the map's own pixels, dashed when it opens an overlay. */
export interface FlowMapArrow {
  key: string
  d: string
  overlay: boolean
}

/** Room an arrow leaves for its head before the screen it reaches. */
const HEAD = 6

/**
 * One arrow for each pair of screens where the first leads to the second, further right. Ways
 * back to an earlier screen are listed on the card alone: their arrows would cross the map.
 */
export function flowMapArrows(
  links: readonly FlowMapLink[],
  anchorOf: (screenId: string) => FlowMapAnchor | null
): FlowMapArrow[] {
  return uniqBy(links, ({ from, to }) => `${from}>${to}`).flatMap(({ from, to, overlay }) => {
    const start = anchorOf(from)
    const end = anchorOf(to)
    if (!start || !end || end.left <= start.right) return []
    const middle = (start.right + end.left) / 2
    const d = `M ${start.right} ${start.y} C ${middle} ${start.y}, ${middle} ${end.y}, ${end.left - HEAD} ${end.y}`
    return [{ key: `${from}>${to}`, d, overlay }]
  })
}
