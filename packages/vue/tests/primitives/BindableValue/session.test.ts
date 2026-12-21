import { describe, expect, test } from 'bun:test'

import type { Variable } from '@kalka/scene-graph'

import type {
  BindingProvider,
  BindingState,
  BindingTarget,
  BoundEditPolicy
} from '#vue/controls/binding-provider/types'
import { createEditSession } from '#vue/primitives/BindableValue/session'

const space: Variable = {
  id: 'space',
  name: 'Space',
  type: 'FLOAT',
  collectionId: 'spacing',
  valuesByMode: { default: 8 },
  description: '',
  hiddenFromPublishing: false
}
const target: BindingTarget = { nodeId: 'card', path: 'width' }

/** A provider with one variable, `space`, that writes down what is asked of it. */
function setup(state: BindingState, policy: BoundEditPolicy, extra: object = {}) {
  const calls: string[] = []
  const provider: BindingProvider<number> = {
    listVariables: () => [],
    filterVariables: () => [],
    getBindingId: () => (state === 'unbound' ? undefined : 'space'),
    getBound: () => space,
    getState: () => state,
    resolve: () => 8,
    bind: (to, id) => calls.push(`bind ${to.nodeId} ${id}`),
    unbind: (from) => calls.push(`unbind ${from.nodeId}`),
    prepareEdit: (key) => ({
      key,
      value: 8,
      set: (value) => calls.push(`set ${value}`),
      restore: () => calls.push('restore')
    }),
    ...extra
  }
  const targets = [target]
  const session = createEditSession<number>({
    provider,
    targets: () => targets,
    state: () => state,
    policy: () => policy,
    label: () => 'Edit width'
  })
  return { calls, session, targets }
}

const batched = (calls: () => string[]) => ({
  beginBatch: (label: string) => calls().push(`begin ${label}`),
  commitBatch: () => calls().push('commit'),
  rollbackBatch: () => calls().push('rollback')
})

describe('an edit of a bound value', () => {
  test('detaches the variable once, and binds it again when it is cancelled', () => {
    const { calls, session, targets } = setup('bound', 'detach-on-edit')
    expect(session.begin()).toBe(true)
    expect(session.begin()).toBe(true)
    expect(session.apply(12)).toBe(false)
    // The selection moves on while the text field is open.
    targets[0] = { nodeId: 'other', path: 'width' }
    session.cancel()
    session.cancel()
    expect(calls).toEqual(['unbind card', 'bind card space'])
  })

  test('writes to the variable instead when the policy says so', () => {
    const { calls, session } = setup('bound', 'edit-variable')
    expect(session.begin()).toBe(true)
    expect(session.apply(12)).toBe(true)
    session.cancel()
    expect(session.apply(20)).toBe(false)
    expect(calls).toEqual(['set 12', 'restore'])
  })

  test('leaves the undo history to put everything back when the provider batches', () => {
    const noted: string[] = []
    const { calls, session } = setup(
      'bound',
      'detach-on-edit',
      batched(() => noted)
    )
    session.begin()
    session.cancel()
    session.begin()
    session.commit()
    expect(noted).toEqual(['begin Edit width', 'rollback', 'begin Edit width', 'commit'])
    expect(calls).toEqual(['unbind card', 'unbind card'])
  })

  test('is refused for a read-only binding, a missing variable and one that cannot be edited', () => {
    expect(setup('bound', 'readonly-when-bound').session.begin()).toBe(false)
    expect(setup('unresolved', 'detach-on-edit').session.begin()).toBe(false)
    const fixed = setup('bound', 'edit-variable', { prepareEdit: undefined })
    expect(fixed.session.begin()).toBe(false)
    expect(fixed.calls).toEqual([])
  })

  test('touches no binding when there is none', () => {
    const { calls, session } = setup('unbound', 'readonly-when-bound')
    expect(session.begin()).toBe(true)
    expect(session.apply(12)).toBe(false)
    session.cancel()
    expect(calls).toEqual([])
  })
})
