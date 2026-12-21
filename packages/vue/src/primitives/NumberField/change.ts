import { clampNumberValue, normalizeNumberValue } from '#vue/controls/number-expression'
import type { BindableValueContext } from '#vue/primitives/BindableValue/types'
import type { NumberFieldMutationSource } from '#vue/primitives/NumberField/types'

interface NumberChangeSource {
  /** The binding the field edits through, when there is one. */
  binding: BindableValueContext<number> | undefined
  /** The value now, and whether the selected layers share it. */
  read: () => { value: number; mixed: boolean }
  /** The value the owner holds, a symbol when it is mixed. */
  model: () => number | symbol
  range: () => { min: number; max: number }
  /** Asks to change the value, and tells whether it may. */
  allow: (source: NumberFieldMutationSource) => boolean
  update: (value: number) => void
  commit: (value: number, previous: number) => void
}

/**
 * One change of a number field at a time, typed, dragged or stepped, from the value it started
 * at to the one it leaves. The binding or the owner is told of each value on the way.
 */
export function createNumberChange({
  binding,
  read,
  model,
  range,
  allow,
  update,
  commit
}: NumberChangeSource) {
  let start = { value: 0, mixed: false }
  let current = 0
  let allowed = false

  function set(value: number) {
    const { min, max } = range()
    current = normalizeNumberValue(clampNumberValue(value, min, max))
    if (binding?.actions.applyValue(current)) return
    if (model() !== current) update(current)
  }

  return {
    get start() {
      return start
    },
    get current() {
      return current
    },
    begin() {
      start = read()
      current = start.value
      allowed = false
    },
    /** Has to come before the first `set` of a change; asks once. */
    request(source: NumberFieldMutationSource): boolean {
      allowed ||= allow(source)
      return allowed
    },
    set,
    commit() {
      if (allowed || start.mixed || current !== start.value) commit(current, start.value)
      binding?.actions.commitMutation()
    },
    /** Puts back the value the change started from. */
    cancel() {
      const moved = current !== start.value || start.mixed !== read().mixed
      if (allowed && moved) {
        current = start.value
        // Always told, even an owner that never took the values on the way.
        if (!binding?.actions.applyValue(current)) update(current)
      }
      binding?.actions.cancelMutation()
    }
  }
}
