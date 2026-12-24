import type { Ref } from 'vue'

import type { Variable } from '@kalka/scene-graph'

/**
 * How a value relates to variables: `mixed` when its targets do not agree, `unresolved` when
 * their variable has no value there.
 */
export type BindingState = 'unbound' | 'bound' | 'mixed' | 'unresolved'
/** What editing a bound value does. */
export type BoundEditPolicy = 'detach-on-edit' | 'edit-variable' | 'readonly-when-bound'
/** How a value is edited: typed, dragged or stepped with the arrow keys. */
export type BindingMutationSource = 'edit' | 'scrub' | 'step'

/** A field of a layer that a variable can set, such as `fills/0/color`. */
export interface BindingTarget {
  nodeId: string
  path: string
}

/** A variable's own value, being edited through a layer that uses it. */
export interface BindingValueEdit<V> {
  /** The same for targets that share the variable and the mode, which are edited once. */
  key: string
  value: V
  set(value: V): void
  /** Puts back what the variable had, an alias included. */
  restore(): void
}

/** The variables that a picker lists. */
interface VariableSource {
  listVariables(): Variable[]
  /** Those whose name has the term in it. */
  filterVariables(term: string): Variable[]
  /** The name of a variable's collection, which pickers group by. */
  collectionName?(variable: Variable): string | undefined
}

/** Changes that are one step to undo once kept. */
export interface BindingBatch {
  keep(): void
  /** Takes every change back. */
  drop(): void
}

/** What a bindable value needs of an app: its variables, and how to bind targets to them. */
export interface BindingProvider<V = unknown> extends VariableSource {
  /** Changes whenever bindings may have, so that what reads them does so again. */
  revision?: Readonly<Ref<unknown>>

  getState(targets: BindingTarget[]): BindingState
  /** The bound variable's id, also when the variable no longer exists. */
  getBindingId(target: BindingTarget): string | undefined
  getBound(target: BindingTarget): Variable | undefined
  /** A variable's value, in the mode of the target's layer when one is given. */
  resolve(variableId: string, target?: BindingTarget): V | undefined

  /** Groups what follows until the batch is kept or dropped, in an app that has an undo history. */
  startBatch?(label: string): BindingBatch
  bind(target: BindingTarget, variableId: string): void
  unbind(target: BindingTarget): void
  /** Shows the targets as if bound while a variable is hovered; `null` ends that. */
  preview?(targets: BindingTarget[], variableId: string | null): void
  /** Makes a variable of the value and binds the target to it. */
  create?(target: BindingTarget, value: V, name: string): void
  /** Starts an edit of the variable itself; nothing when the target's mode has no value. */
  prepareEdit?(variableId: string, target: BindingTarget): BindingValueEdit<V> | undefined
}
