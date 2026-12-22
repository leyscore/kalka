import { expect, test } from '@playwright/test'

import { expectPicture } from '#tests/helpers/editor/picture'
import { CORAL, showOthers, SKY } from '#tests/helpers/editor/presence'
import { useEditor } from '#tests/helpers/editor/session'

test.use({ viewport: { width: 900, height: 700 } })

const editor = useEditor('/?test&no-chrome&no-rulers')

test('the names of others are kerned, and cut when they are too long', async () => {
  const people = [
    ['Orbit', SKY],
    ['Ava Yoder', CORAL],
    ['A collaborator with a very long display name', SKY]
  ] as const
  await showOthers(
    editor,
    people.map(([name, color], row) => ({
      kind: 'person',
      name,
      color,
      x: 80,
      y: 80 * (row + 1)
    }))
  )
  await expect(editor.page.locator('svg text')).toHaveText([
    'Orbit',
    'Ava Yoder',
    /^A collaborator with .*…$/
  ])
  await expectPicture(editor, 'cursor-labels', {}, [400, 320])
})
