import type { ComputedRef, Ref, VNode } from 'vue'

import type { NumberExpressionError } from '#vue/controls/number-expression'
import type { PresenceAttrs } from '#vue/internal/part-attrs'

/** What may be done to a bound value: change it, only look at it, or change it once detached. */
export type NumberFieldEditPolicy = 'editable' | 'readonly' | 'detach-on-edit'
/** How a change was made: typed, dragged, or with the arrow keys. */
export type NumberFieldMutationSource = 'edit' | 'scrub' | 'step'

export interface NumberFieldRootProps {
  /** The number, or a symbol such as `MIXED` when the selected layers do not share one. */
  modelValue: number | symbol
  /** Lowest value the field accepts. */
  min?: number
  /** Highest value the field accepts, and what a percentage typed in it is a part of. */
  max?: number
  /** What one arrow key, or one pixel of a drag, adds. */
  step?: number
  /** Makes a drag change the value faster, above 1, or slower. */
  sensitivity?: number
  /** Shown in place of a mixed value. */
  placeholder?: string
  /** Accessible name of the field. */
  ariaLabel?: string
  /** Turns off typing, dragging and the arrow keys. */
  disabled?: boolean
  /** Edit through the BindableValue around the field. Turn off for a value beside the bound one. */
  inheritBinding?: boolean
  /** The value comes from a binding the owner keeps itself. */
  bound?: boolean
  /** What may be done to a value the owner bound itself. */
  editPolicy?: NumberFieldEditPolicy
}

export interface NumberFieldRootEmits {
  /** The value while it changes, and once an expression is worked out. */
  (event: 'update:modelValue', value: number): void
  /** An edit that changed the value is over; both values make one step to undo. */
  (event: 'commit', value: number, previous: number): void
  /** An edit was given up, or could not be read, and the value put back. */
  (event: 'cancel'): void
  /** The text field was opened or closed. */
  (event: 'editing-change', editing: boolean): void
  /** What was typed cannot be worked out. */
  (event: 'invalid', expression: string, reason: NumberExpressionError): void
  /** A value the owner bound itself is about to change and has to be detached. */
  (event: 'detach-request', source: NumberFieldMutationSource): void
}

export type NumberFieldState = Record<
  'editing' | 'scrubbing' | 'mixed' | 'disabled' | 'bound',
  boolean
>

export type NumberFieldStateAttrs = PresenceAttrs<keyof NumberFieldState>

/** For the element around the field, which is the spinbutton until its text field opens. */
export type NumberFieldRootAttrs = NumberFieldStateAttrs &
  Partial<Record<`aria-value${'now' | 'min' | 'max'}`, number>> & {
    'aria-label'?: string
    'aria-readonly'?: true
    'aria-disabled'?: 'true'
    /** Out of the tab order while the field is disabled. */
    tabindex: 0 | -1 | undefined
    role: 'spinbutton' | undefined
    onKeydown(event: KeyboardEvent): void
    onFocus(): void
  }

export interface NumberFieldActions {
  /** Follows the pointer from here; released without moving, it opens the text field instead. */
  startScrub(event: PointerEvent): void
  startEdit(): void
  /** Replaces what is typed; a plain number shows on the canvas at once. */
  setDraft(value: string): void
  commitEdit(event?: Event): void
  cancelEdit(): void
  /** Listens to the keys pressed in the text field. */
  keydown(event: KeyboardEvent): void
  /** Listens to what is typed in the text field. */
  input(event: Event): void
}

export type NumberFieldSlotProps = NumberFieldState &
  Required<Pick<NumberFieldRootProps, 'modelValue' | 'placeholder'>> & {
    /** What is typed so far. */
    draftValue: string
    /** The value as text, empty when it is mixed. */
    displayValue: string
    /** The same as `mixed`. */
    isMixed: boolean
    /** Bind it to the element that wraps the text field. */
    attrs: NumberFieldRootAttrs
    state: NumberFieldState
    actions: NumberFieldActions
  }

export interface NumberFieldRootSlots {
  /** The field's state and actions, for the elements the owner renders. */
  default(field: NumberFieldSlotProps): VNode[]
}

export interface NumberFieldValueSlots {
  /** The value shown while the text field is closed. */
  default(field: NumberFieldSlotProps & { value: string }): VNode[]
}

/** What the field's parts read besides what its slot gets. */
interface NumberFieldReading {
  modelValue: number | symbol
  numericValue: number
  displayValue: string
  isMixed: boolean
  disabled: boolean
  bound: boolean
  min: number
  max: number
  step: number
  ariaLabel: string | undefined
  state: NumberFieldState
  stateAttrs: NumberFieldStateAttrs
  rootAttrs: NumberFieldRootAttrs
  slotProps: NumberFieldSlotProps
}

type Computed<T> = { [Name in keyof T]: ComputedRef<T[Name]> }

export interface NumberFieldContext extends Computed<NumberFieldReading> {
  draftValue: Ref<string>
  editing: Ref<boolean>
  scrubbing: Ref<boolean>
  /** The text field, while it is open. */
  inputRef: Ref<HTMLInputElement | null>
  /** Why the last expression typed could not be worked out. */
  invalidReason: Ref<NumberExpressionError | null>
  actions: NumberFieldActions
}
