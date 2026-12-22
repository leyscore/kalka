import { test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture } from '#tests/helpers/editor/picture'
import { CORAL, showOthers, SKY } from '#tests/helpers/editor/presence'
import { useEditor } from '#tests/helpers/editor/session'

test.use({ viewport: { width: 900, height: 700 } })

const editor = useEditor('/?test&no-chrome&no-rulers')

test('others have an arrow of their color, and agents a sparkle by their name', async () => {
  const { Card } = await editor.arrange([
    { ...box('Card', 160, 100, 220, 220), fills: [solidPaint(0.9, 0.9, 0.92)] }
  ])
  await showOthers(editor, [
    { kind: 'person', name: 'Ana', color: CORAL, x: 120, y: 120 },
    { kind: 'agent', name: 'Fern', color: CORAL, x: 220, y: 220, selection: [Card] },
    { kind: 'agent', name: 'Orbit', color: SKY, x: 440, y: 180 }
  ])
  await expectPicture(editor, 'presence-cursors', {}, [600, 420])
})
