import type { ShallowUnwrapRef, VNode } from 'vue'

import type { useLayout } from '#vue/controls/layout/use'

type LayoutControls = ReturnType<typeof useLayout>

/** The layout edits a panel makes, which the slot gets as `actions`. */
export const LAYOUT_ACTIONS = [
  'setLayoutDirection',
  'setAlignment',
  'setGapAuto',
  'updateProp',
  'commitProp',
  'cancelPreview',
  'setAxisSizing',
  'updateAxisSize',
  'commitAxisSize',
  'addSizeLimit',
  'removeSizeLimit',
  'updateSizeLimit',
  'commitSizeLimit',
  'setSizeLimitToCurrent',
  'toggleIndividualPadding',
  'setHorizontalPadding',
  'commitHorizontalPadding',
  'setVerticalPadding',
  'commitVerticalPadding',
  'addTrack',
  'removeTrack',
  'updateGridTrack'
] as const satisfies readonly (keyof LayoutControls)[]

type LayoutAction = (typeof LAYOUT_ACTIONS)[number]

/** Everything else the control returns: what the panel shows. */
export type LayoutControlsRootSlotProps = ShallowUnwrapRef<Omit<LayoutControls, LayoutAction>> & {
  actions: Pick<LayoutControls, LayoutAction>
}

export interface LayoutControlsRootSlots {
  /** The selected layer's layout, and the edits of it. */
  default(layout: LayoutControlsRootSlotProps): VNode[]
}
