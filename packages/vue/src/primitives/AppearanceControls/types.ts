import type { ShallowUnwrapRef, VNode } from 'vue'

import type { BlendMode } from '@kalka/scene-graph'

import type { CornerGeometryKey } from '#vue/controls/appearance/types'
import type { useAppearance } from '#vue/controls/appearance/use'

type AppearanceControls = ReturnType<typeof useAppearance>

/** `update…` shows a value while it changes; `commit…` records the change for undo. */
export interface AppearanceControlsActions {
  updateProp(field: string, value: number): void
  commitProp(field: string, value: number, before: number): void
  toggleVisibility(): void

  setBlendMode(mode: BlendMode): void
  /** Shows a blend mode on the selection while it is hovered; `null` takes it away. */
  previewBlendMode(mode: BlendMode | null): void

  /** Switches between one radius for all corners and one for each. */
  toggleIndependentCorners(): void
  updateUniformRadius(radius: number): void
  commitUniformRadius(): void
  updateCornerProp(corner: CornerGeometryKey, value: number): void
  commitCornerProp(corner: CornerGeometryKey, value: number, previous: number): void

  /** A polygon's sides, or a star's points. */
  updatePointCount(count: number): void
  commitPointCount(count: number): void
  /** A star's inner radius, as a percentage of its outer one. */
  updateStarRatio(percent: number): void
  commitStarRatio(percent: number): void
}

/** What the panel shows; a value the selected layers do not share is `MIXED`. */
export const APPEARANCE_STATE = [
  'node',
  'isMulti',
  'active',
  'opacityPercent',
  'blendModeValue',
  'visibilityState',
  'hasCornerRadius',
  'independentCorners',
  'showIndependentCorners',
  'cornerRadiusValue',
  'cornerRadiusBindingPaths',
  'cornerSmoothingPercent',
  // Count shows when every selected layer is a polygon or a star, Ratio when every one is a star.
  'hasPointCount',
  'hasStarRatio',
  'pointCountValue',
  'starRatioPercent'
] as const satisfies readonly (keyof AppearanceControls)[]

export type AppearanceControlsRootSlotProps = ShallowUnwrapRef<
  Pick<AppearanceControls, (typeof APPEARANCE_STATE)[number]>
> & { actions: AppearanceControlsActions }

export interface AppearanceControlsRootSlots {
  /** The look of the selected layers, and the edits of it. */
  default(appearance: AppearanceControlsRootSlotProps): VNode[]
}
