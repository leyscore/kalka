import { expect, test } from '@playwright/test'

import { LibraryDesk } from '#tests/helpers/editor/libraries'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()
const desk = new LibraryDesk(editor)

test('publishing without a library ID says what is missing, then publishes once it is given', async () => {
  await editor.arrange([{ type: 'COMPONENT', name: 'Button', width: 80, height: 32 }])
  await desk.openPublish()
  const { publishDialog: dialog } = desk
  await dialog.getByLabel('Library name').fill('UI Kit')
  await dialog.getByLabel('Library ID').fill('')
  await dialog.getByRole('button', { name: 'Publish library' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(dialog.getByLabel('Library ID')).toBeVisible()

  await dialog.getByLabel('Library ID').fill('ui-kit')
  await desk.confirmPublish()
})
