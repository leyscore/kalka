import type { PrimitiveProps } from 'reka-ui'

import type { GradientStop } from '@kalka/scene-graph'

export interface GradientEditorStopProps extends PrimitiveProps {
  stop: GradientStop
  index: number
  /** Whether this is the stop being edited. */
  active: boolean
  /** Whether the pointer is moving the stop. */
  dragging?: boolean
  /** Expose the stop as a slider the keyboard can move. */
  interactive?: boolean
  /** Let Delete and Backspace remove the stop. */
  removable?: boolean
  /** How far, in percent, one arrow key moves the stop; Shift moves it ten times as far. */
  positionStep?: number
  /** Accessible name; the stop's rank is used without it. */
  label?: string
}

export interface GradientEditorStopActions {
  select: () => void
  /** Moves the stop to a percentage of the gradient. */
  updatePosition: (percent: number) => void
  updateColor: (hex: string) => void
  /** Sets how opaque the stop is, in percent. */
  updateOpacity: (percent: number) => void
  remove: () => void
}

export type GradientEditorStopSlotProps = Required<
  Pick<GradientEditorStopProps, 'stop' | 'index' | 'active' | 'dragging'>
> & {
  /** The same as `active`. */
  selected: boolean
  positionPercent: number
  opacityPercent: number
  /** The color as six hex digits, without its opacity. */
  hex: string
  /** The color as CSS, with its opacity. */
  css: string
  actions: GradientEditorStopActions
}

export interface GradientEditorStopSlots {
  default?: (stop: GradientEditorStopSlotProps) => unknown
}
