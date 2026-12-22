import type { PrimitiveProps } from 'reka-ui'

import type { GradientStop } from '@kalka/scene-graph'

/** One stop of a gradient, by its rank. */
interface PlacedStop {
  index: number
  stop: GradientStop
  /** Whether this is the stop being edited. */
  active: boolean
}

export interface GradientEditorStopProps extends PlacedStop, PrimitiveProps {
  /** Accessible name; the stop's rank is used without it. */
  label?: string
  /** Whether the pointer is moving the stop. */
  dragging?: boolean
  /** Expose the stop as a slider the keyboard can move. */
  interactive?: boolean
  /** How far, in percent, one arrow key moves the stop; Shift moves it ten times as far. */
  positionStep?: number
  /** Let Delete and Backspace remove the stop. */
  removable?: boolean
}

/** What a stop asks its owner for, each with the stop's rank first. */
export type GradientEditorStopEvents = {
  select: [index: number]
  remove: [index: number]
  /** Moves the stop to a percentage of the gradient. */
  updatePosition: [index: number, percent: number]
  /** Sets how opaque the stop is, in percent. */
  updateOpacity: [index: number, percent: number]
  updateColor: [index: number, hex: string]
}

/** The same edits, for the stop they are given to. */
export type GradientEditorStopActions = {
  [Name in keyof GradientEditorStopEvents]: GradientEditorStopEvents[Name] extends [
    number,
    ...infer Rest
  ]
    ? (...args: Rest) => void
    : never
}

export type GradientEditorStopSlotProps = PlacedStop & {
  dragging: boolean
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
