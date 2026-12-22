import type { PrimitiveProps } from 'reka-ui'
import type { ComputedRef, Ref, VNode } from 'vue'

import type { Variable } from '@kalka/scene-graph'

import type {
  BindingMutationSource,
  BindingProvider,
  BindingState,
  BindingTarget,
  BoundEditPolicy
} from '#vue/controls/binding-provider/types'
import type { PresenceAttrs } from '#vue/internal/part-attrs'

export type BindableValueTriggerProps = PrimitiveProps

export interface BindableValueRootProps<V = unknown> {
  /** Reads and changes the bindings; the nearest one provided is used without it. */
  provider?: BindingProvider<V>
  /** The layer properties the field stands for. */
  targets: BindingTarget[]
  /** The value the layers hold themselves, for when no variable gives it. */
  value: V
  /** What editing the field does to a bound value. @default 'detach-on-edit' */
  policy?: BoundEditPolicy
  /** Names the edit in the undo history. @default 'Edit bound value' */
  batchLabel?: string
}

/** One of the binding states is present at a time. */
export interface BindableValueStateAttrs extends PresenceAttrs<BindingState | 'picker-open'> {
  'data-policy': BoundEditPolicy
}

export interface BindableValueActions<V = unknown> {
  /** Binds the targets to a variable and closes the picker. */
  bind(variableId: string): void
  /** Shows the field as if bound to a hovered variable; `null` takes it away. */
  preview(variableId: string | null): void
  /** Makes a variable of the field's value and binds the first target to it. */
  create(name: string): void
  /** Leaves the targets with the value they show. */
  unbind(): void

  /** Looks for variables in the picker. */
  setSearchTerm(term: string): void
  togglePicker(): void
  openPicker(): void
  closePicker(): void

  /** Starts an edit of the value, and tells whether the policy allows it. */
  beginMutation(source: BindingMutationSource): boolean
  /** Writes to the bound variable, and tells whether there is one to write to. */
  applyValue(value: V): boolean
  commitMutation(): void
  /** Ends the edit and puts back the bindings and values it started from. */
  cancelMutation(): void
}

/** What a field shows of its binding. */
interface BindingView<V> {
  state: BindingState
  /** The variable every target is bound to. */
  variable: Variable | undefined
  /** The value that variable gives the first target. */
  resolvedValue: V | undefined
  policy: BoundEditPolicy
  /** The variables the picker lists for its search. */
  variables: Variable[]
  stateAttrs: BindableValueStateAttrs
}

export interface BindableValueSlotProps<V = unknown> extends BindingView<V> {
  /** The first target's binding, which outlives a deleted variable. */
  bindingId: string | undefined
  open: boolean
  searchTerm: string
  actions: BindableValueActions<V>
}

export interface BindableValueRootSlots<V = unknown> {
  /** The field, given its binding and the changes it can make to it. */
  default(binding: BindableValueSlotProps<V>): VNode[]
}

type Computed<T> = { [Name in keyof T]: ComputedRef<T[Name]> }

export interface BindableValueContext<V = unknown> extends Computed<BindingView<V>> {
  provider: BindingProvider<V>
  targets: ComputedRef<BindingTarget[]>
  value: ComputedRef<V>
  open: Ref<boolean>
  searchTerm: Ref<string>
  slotProps: ComputedRef<BindableValueSlotProps<V>>
  actions: BindableValueActions<V>
}
