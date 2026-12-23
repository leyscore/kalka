import type { PrimitiveProps } from 'reka-ui'

import type { Fill } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import type { BindingState } from '#vue/controls/binding-provider/types'
import type { BindableValueStateAttrs } from '#vue/primitives/BindableValue/types'

/** The kinds of paint a picker shows; every gradient shape is one kind. */
export type FillCategory = 'SOLID' | 'GRADIENT' | 'IMAGE' | 'VIDEO' | 'PATTERN'

/** Turns the fill into another kind, keeping what the two kinds share. */
export type FillActions = Record<'toSolid' | 'toGradient' | 'toImage' | 'toVideo', () => void>

/** How a fill reads at a glance. */
interface FillLook {
  fill: Fill
  category: FillCategory
  /** Whether anything behind the fill shows through it. */
  transparent: boolean
}

export interface FillRootSlotProps extends FillLook {
  /** CSS background that previews the fill. */
  swatchBackground: string
  actions: FillActions
}

export interface FillRootSlots {
  default?: (model: FillRootSlotProps) => unknown
}

export interface FillSwatchProps extends PrimitiveProps {
  /** The fill to preview. */
  fill: Fill
  /** Accessible name; the kind of fill is used without it. */
  label?: string
}

type NoneOr<Fields> = { [Name in keyof Fields]: Fields[Name] | undefined }

/** How the variable binding around a swatch stands, when there is one. */
interface SwatchBinding {
  stateAttrs: BindableValueStateAttrs
  bindingState: BindingState
}

export interface FillSwatchSlotProps extends FillLook, NoneOr<SwatchBinding> {
  /** CSS background that previews the fill. */
  background: string
  color: Color
}

export interface FillSwatchSlots {
  default?: (swatch: FillSwatchSlotProps) => unknown
}
