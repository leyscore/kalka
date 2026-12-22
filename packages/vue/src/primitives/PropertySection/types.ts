import type { PrimitiveProps } from 'reka-ui'
import type { ComputedRef, VNode } from 'vue'

import type { PresenceAttrs } from '#vue/internal/part-attrs'

export interface PropertySectionRootProps {
  /** Whether the section is expanded, when its owner controls it. */
  open?: boolean
  /** Whether a section that controls itself starts expanded. @default true */
  defaultOpen?: boolean
  /** The section has nothing to show yet. @default false */
  empty?: boolean
  /** Keeps the section as it is, open or closed. @default false */
  disabled?: boolean
  /** Take collapsed content out of the DOM instead of hiding it. @default false */
  unmountOnHide?: boolean
}

export type PropertySectionPartProps = PrimitiveProps

/** State every part carries, so a theme can style any of them from it. */
export interface PropertySectionStateAttrs extends PresenceAttrs<'empty' | 'disabled'> {
  'data-state': 'open' | 'closed'
}

/** Expands and collapses the section; each does nothing while it is disabled. */
export type PropertySectionActionAPI = Record<'open' | 'close' | 'toggle', () => void>

interface SectionState {
  /** Whether the content shows. */
  open: boolean
  /** Whether there is nothing to show yet. */
  empty: boolean
  stateAttrs: PropertySectionStateAttrs
}

export type PropertySectionSlotProps = SectionState & { actions: PropertySectionActionAPI }

export interface PropertySectionRootSlots {
  default(section: PropertySectionSlotProps): VNode[]
}

type Shared = SectionState & { disabled: boolean; slotProps: PropertySectionSlotProps }

export type PropertySectionContext = {
  [Name in keyof Shared]: ComputedRef<Shared[Name]>
} & { actions: PropertySectionActionAPI }
