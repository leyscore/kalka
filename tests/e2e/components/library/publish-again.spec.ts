import { expect, test } from '@playwright/test'

import { LibraryDesk } from '#tests/helpers/editor/libraries'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()
const desk = new LibraryDesk(editor)

test('publishing again right away keeps the library and has nothing new to send', async () => {
  await editor.arrange([{ type: 'COMPONENT', name: 'Button', width: 80, height: 32 }])
  await desk.publishAs('publish-again', 'Publish again')

  await desk.openPublish()
  const { publishDialog: dialog } = desk
  await expect(dialog.getByLabel('Library ID')).toHaveValue('publish-again')
  await expect(dialog.getByLabel('Library ID')).toBeDisabled()
  await expect(dialog.getByText('No asset changes')).toBeVisible()
})
