import { prepareBindingEdits } from '#vue/controls/binding-provider/prepare-edits'
import type {
  BindingBatch,
  BindingProvider,
  BindingState,
  BindingTarget,
  BindingValueEdit,
  BoundEditPolicy
} from '#vue/controls/binding-provider/types'

interface EditSessionSource<V> {
  provider: BindingProvider<V>
  targets: () => BindingTarget[]
  state: () => BindingState
  policy: () => BoundEditPolicy
  /** Names the edit in the undo history. */
  label: () => string
}

/** An edit under way: how to write a value into the variables, and how to put everything back. */
interface EditSession<V> {
  edits: BindingValueEdit<V>[]
  restore(): void
  /** The step to undo the edit is grouped into, which can also take it back whole. */
  batch?: BindingBatch
}

/**
 * An edit of a bindable value, from the first change of a draft or a scrub to its commit or
 * cancel. It holds on to the targets it began with, so a selection that changes meanwhile does
 * not redirect it.
 */
export function createEditSession<V>({
  provider,
  targets,
  state,
  policy,
  label
}: EditSessionSource<V>) {
  let session: EditSession<V> | undefined

  /** The bindings to put back if detaching them is cancelled. */
  function captureBindings(): Map<BindingTarget, string> {
    const bindings = new Map<BindingTarget, string>()
    for (const target of targets()) {
      const id = provider.getBindingId(target)
      if (id) bindings.set({ ...target }, id)
    }
    return bindings
  }

  /** What an edit changes and detaches, and how to put that back; nothing if it cannot be done. */
  function plan(from: BindingState): { edit: EditSession<V>; detach: BindingTarget[] } | undefined {
    if (from === 'unbound') return { edit: { edits: [], restore: () => undefined }, detach: [] }
    if (policy() === 'edit-variable') {
      const edits = prepareBindingEdits(provider, targets())
      if (!edits) return undefined
      const restore = () => edits.forEach((edit) => edit.restore())
      return { edit: { edits, restore }, detach: [] }
    }
    const bindings = captureBindings()
    const restore = () => bindings.forEach((id, target) => provider.bind(target, id))
    return { edit: { edits: [], restore }, detach: targets() }
  }

  /** Starts an edit, or carries on with the one under way. Returns whether the value may change. */
  function begin(): boolean {
    if (session) return true
    const from = state()
    if (from === 'unresolved') return false
    if (from === 'bound' && policy() === 'readonly-when-bound') return false

    const planned = plan(from)
    if (!planned) return false
    session = planned.edit
    session.batch = provider.startBatch?.(label())
    for (const target of planned.detach) provider.unbind(target)
    return true
  }

  /** Writes to the variables being edited. Returns whether there are any. */
  function apply(value: V): boolean {
    if (!session?.edits.length) return false
    for (const edit of session.edits) edit.set(value)
    return true
  }

  function commit() {
    if (!session) return
    session.batch?.keep()
    session = undefined
  }

  function cancel() {
    if (!session) return
    if (session.batch) session.batch.drop()
    else session.restore()
    session = undefined
  }

  return { begin, apply, commit, cancel }
}
