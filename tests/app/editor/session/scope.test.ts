import { expect, test } from 'bun:test'

import { effectScope, getCurrentScope, onScopeDispose, type EffectScope } from 'vue'

import { inScopeOfItsOwn } from '@/app/editor/session/scope'

test('a store cleans up when it is disposed of, and only then', () => {
  const cleaned: string[] = []
  const create = inScopeOfItsOwn((name: string) => {
    onScopeDispose(() => cleaned.push(name))
    return { name }
  })
  const component = effectScope()
  const store = component.run(() => create('shop'))

  // The component that opened the document goes away; the document stays open.
  component.stop()
  expect(cleaned).toEqual([])

  store?.dispose()
  store?.dispose()
  expect(cleaned).toEqual(['shop'])
})

test('a store that could not be built leaves nothing behind', () => {
  let scope: EffectScope | undefined
  const create = inScopeOfItsOwn((): object => {
    scope = getCurrentScope()
    throw new Error('No memory left')
  })
  expect(create).toThrow('No memory left')
  expect(scope?.active).toBe(false)
})
