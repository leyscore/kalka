import { afterEach, expect, spyOn, test } from 'bun:test'

import { effectScope } from 'vue'

import { drawingKeys } from '@/app/editor/drawing-services/keys'
import { useMediaKeyEditor, type MediaKeyService } from '@/app/settings/media/use'

let scope = effectScope()
afterEach(async () => {
  scope.stop()
  scope = effectScope()
  await drawingKeys.set('fal', '')
})

function openEditor(service: MediaKeyService) {
  const editor = scope.run(() => useMediaKeyEditor(service))
  if (!editor) throw new Error('The editor did not open')
  return editor
}

test('a key is saved for its own service, and taken away only once that is saved', async () => {
  const editor = openEditor('fal')
  editor.key.value = ' for fal '
  expect(editor.dirty.value).toBe(true)
  expect(await editor.save()).toBe(true)
  expect(await drawingKeys.read('fal')).toBe('for fal')
  expect(await drawingKeys.read('recraft')).toBeNull()
  editor.clearCredential()
  expect(editor.keyStatus.value).toBe('missing')
  expect(await drawingKeys.read('fal')).toBe('for fal')
  await editor.save()
  expect(await drawingKeys.read('fal')).toBeNull()
})

test('a key that could not be saved stays typed, with the reason', async () => {
  const saving = spyOn(drawingKeys, 'set').mockRejectedValueOnce(new Error('Keychain locked'))
  const editor = openEditor('fal')
  editor.key.value = 'new key'
  expect(await editor.save()).toBe(false)
  expect([editor.key.value, editor.error.value]).toEqual(['new key', 'Keychain locked'])
  saving.mockRestore()
})

test('a save that ends once the editor is closed does not say it is done', async () => {
  const editor = openEditor('fal')
  editor.key.value = 'late'
  const saving = editor.save()
  scope.stop()
  expect(await saving).toBe(false)
  expect(editor.key.value).toBe('')
})
