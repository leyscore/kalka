import { prepareBindingEdits } from '#vue/controls/binding-provider/prepare-edits'
import type {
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
  /** The provider groups an edit into one step to undo, and can take it back whole. */
  const batches =
    provider.beginBatch !== undefined &&
    provider.commitBatch !== undefined &&
    provider.rollbackBatch !== undefined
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

  function beginBatch() {
    if (batches) provider.beginBatch?.(label())
  }

  /** Starts an edit, or carries on with the one under way. Returns whether the value may change. */
  function begin(): boolean {
    if (session) return true
    const from = state()
    if (from === 'unresolved') return false
    if (from === 'bound' && policy() === 'readonly-when-bound') return false

    if (from === 'unbound') {
      session = { edits: [], restore: () => undefined }
      beginBatch()
      return true
    }

    if (policy() === 'edit-variable') {
      const edits = prepareBindingEdits(provider, targets())
      if (!edits) return false
      session = {
        edits,
        restore: () => {
          for (const edit of edits) edit.restore()
        }
      }
      beginBatch()
      return true
    }

    const bindings = captureBindings()
    session = {
      edits: [],
      restore: () => {
        for (const [target, variableId] of bindings) provider.bind(target, variableId)
      }
    }
    beginBatch()
    for (const target of targets()) provider.unbind(target)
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
    if (batches) provider.commitBatch?.()
    session = undefined
  }

  function cancel() {
    if (!session) return
    if (batches) provider.rollbackBatch?.()
    else session.restore()
    session = undefined
  }

  return { begin, apply, commit, cancel }
}
