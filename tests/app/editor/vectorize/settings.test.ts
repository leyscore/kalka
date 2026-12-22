import { afterEach, expect, test } from 'bun:test'

import { effectScope, nextTick, ref } from 'vue'

import type { VectorizerID } from '@/app/editor/vectorize'
import { useVectorizeSettings } from '@/app/editor/vectorize/settings/use'
import { createDeferred } from '@/app/runtime/deferred'

type Services = Parameters<typeof useVectorizeSettings>[2]

let scope = effectScope()
afterEach(() => {
  scope.stop()
  scope = effectScope()
})

function openEditor(services: Services) {
  const typed = ref('')
  const service = ref<VectorizerID>('recraft')
  const editor = scope.run(() => useVectorizeSettings(typed, service, services))
  if (!editor) throw new Error('The editor did not open')
  return { ...editor, typed, service }
}

test('each service has a key of its own', async () => {
  const editor = openEditor({
    status: async (id) => (id === 'fal' ? 'configured' : 'missing'),
    set: async () => undefined
  })
  expect(editor.provider.value.name).toBe('Recraft')
  expect(editor.providerOptions.map(({ value }) => value)).toEqual(['recraft', 'fal'])
  editor.typed.value = 'for recraft'
  editor.service.value = 'fal'
  expect(editor.typed.value).toBe('')
  await nextTick()
  expect(editor.provider.value.name).toBe('fal.ai')
  expect(editor.keyStatus.value).toBe('configured')
})

test('a save that ends after another service was picked leaves its new key alone', async () => {
  const held = createDeferred<undefined>()
  const editor = openEditor({ status: async () => 'missing', set: () => held.promise })
  editor.typed.value = 'first'
  const saving = editor.saveCredential()
  editor.service.value = 'fal'
  editor.typed.value = 'second'
  held.resolve(undefined)
  expect(await saving).toBe(false)
  expect(editor.typed.value).toBe('second')
  expect(editor.error.value).toBe('')
})

test('a key that could not be saved or taken away stays typed, with the reason', async () => {
  const editor = openEditor({
    status: async () => 'configured',
    set: async () => {
      throw new Error('Keychain locked')
    }
  })
  editor.typed.value = 'new key'
  for (const attempt of [editor.saveCredential, editor.clearCredential]) {
    expect(await attempt()).toBe(false)
    expect(editor.typed.value).toBe('new key')
    expect(editor.error.value).toBe('Keychain locked')
  }
})
