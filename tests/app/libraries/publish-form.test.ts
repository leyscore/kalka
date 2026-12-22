import { expect, test } from 'bun:test'

import { effectScope, nextTick, ref } from 'vue'

import { MemoryLibraryCatalog } from '@kalka/core/library'

import { createEditorStore } from '@/app/editor/session'
import { LibraryService } from '@/app/libraries/service'
import { usePublishLibrary } from '@/components/libraries/publish/usePublishLibrary'

import { componentsOf } from '#tests/helpers/library-kit'

/** The publishing form of a document, with `reopen` to close it and open it again. */
function publishingForm(widths: Record<string, number>) {
  const editor = createEditorStore(componentsOf(widths))
  const open = ref(true)
  const service = new LibraryService(new MemoryLibraryCatalog())
  const form = effectScope().run(() => usePublishLibrary(open, editor, service))
  if (!form) throw new Error('The form did not start')
  const settled = async () => {
    await nextTick()
    while (form.loading.value) await Bun.sleep(1)
  }
  return {
    editor,
    open,
    form,
    settled,
    async reopen() {
      open.value = false
      await nextTick()
      open.value = true
      await settled()
    }
  }
}

test('everything is picked at first, and the checkbox over the list follows the search', async () => {
  const { form, settled } = publishingForm({ Button: 80, Card: 200 })
  await settled()
  expect([...form.selected.value]).toEqual(['button', 'card'])
  form.query.value = ' BUT '
  expect(form.visible.value.map((change) => change.name)).toEqual(['Button'])
  form.selectVisible(false)
  expect(form.allSelected.value).toBe(false)
  form.query.value = ''
  expect(form.allSelected.value).toBe('indeterminate')
  form.select(['button'], true)
  expect(form.allSelected.value).toBe(true)
})

test('a missing id or name is said, and publishing closes the form', async () => {
  const { form, open, settled } = publishingForm({ Button: 80 })
  await settled()
  form.name.value = 'Kit'
  await form.publish()
  const idMissing = form.error.value
  form.libraryId.value = 'kit'
  form.name.value = ' '
  await form.publish()
  expect(idMissing).not.toBe('')
  expect(['', idMissing]).not.toContain(form.error.value)
  expect(open.value).toBe(true)
  form.name.value = 'Kit'
  await form.publish()
  expect([form.error.value, open.value]).toEqual(['', false])
})

test('what was typed stays for the document, and is not taken to another one', async () => {
  const { editor, form, reopen, settled } = publishingForm({ Button: 80 })
  await settled()
  form.libraryId.value = 'kit'
  await reopen()
  expect(form.libraryId.value).toBe('kit')
  form.name.value = 'Kit'
  await form.publish()
  await reopen()
  expect([form.libraryId.value, form.name.value]).toEqual(['kit', 'Kit'])
  expect(form.changes.value).toEqual([])

  editor.replaceGraph(componentsOf({ Menu: 90 }))
  await reopen()
  expect(form.libraryId.value).toBe('')
  expect(form.changes.value).toMatchObject([{ key: 'menu', kind: 'added' }])
})
