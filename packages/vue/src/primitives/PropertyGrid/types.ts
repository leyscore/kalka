import type { VNode } from 'vue'

export type PropertyGridColumns = 1 | 2 | 3
/** Fields of the same width, or a first field wider than the rest. */
export type PropertyGridDistribution = 'equal' | 'wide-first'

export interface PropertyGridRootProps {
  /** How many fields share a row. @default 1 */
  columns?: PropertyGridColumns
  /** How the row's width is shared between them. @default 'equal' */
  distribution?: PropertyGridDistribution
}

export interface PropertyGridRootSlots {
  /** The fields; the theme lays them out from the root's data attributes. */
  default(): VNode[]
  /** Controls beside the fields that keep their own width, such as a link button. */
  actions?(): VNode[]
}
