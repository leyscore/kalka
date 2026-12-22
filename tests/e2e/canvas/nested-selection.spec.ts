import { expect, test } from '@playwright/test'

import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor, type Point } from '#tests/helpers/editor/session'

const editor = useEditor()

/** Runs a gesture with the shortcut key held, which reaches layers inside others. */
async function reachingIn(gesture: () => Promise<void>) {
  await editor.page.keyboard.down('ControlOrMeta')
  try {
    await gesture()
  } finally {
    await editor.page.keyboard.up('ControlOrMeta')
  }
  await editor.canvas.waitForRender()
}

test('Cmd in the empty part of a frame inside another: a drag marks, a click selects', async () => {
  // Drawn with the tools, one in the other, as a person does.
  await editor.draw('f', 60, 60, 500, 400)
  const outer = await editor.selected()
  await editor.draw('f', 80, 80, 460, 360)
  const inner = await editor.selected()
  await editor.draw('r', 120, 120, 60, 60)
  const first = await editor.selected()
  await editor.draw('r', 240, 120, 60, 60)
  const second = await editor.selected()
  expect([inner.parentId, first.parentId, second.parentId]).toEqual([outer.id, inner.id, inner.id])
  await editor.press('Escape')

  await reachingIn(() => editor.drag({ x: 100, y: 400 }, { x: 320, y: 110 }, 10))
  expect(new Set(await editor.selection())).toEqual(new Set([first.id, second.id]))
  expect(await editor.layer(inner.id)).toMatchObject({ x: inner.x, y: inner.y })

  await reachingIn(() => editor.click(400, 400))
  expect(await editor.selection()).toEqual([inner.id])
})

test('a drag inside the selected layer moves it, even from under another one', async () => {
  const { Under, Over } = await editor.arrange([
    { ...box('Under', 160, 160, 100, 100), fills: [solidPaint(0.8, 0.8, 0.8)] },
    { ...box('Over', 160, 160, 180, 180), fills: [solidPaint(0.6, 0.6, 0.6)] }
  ])
  const shared: Point = { x: 220, y: 220 }
  // Selected where nothing covers it, then dragged from where the other one does.
  await editor.click(120, 120)
  await editor.drag(shared, { x: 260, y: 220 })
  expect((await editor.layer(Under)).x).toBeGreaterThan(100)
  expect((await editor.layer(Over)).x).toBe(180)

  // A click there still selects the one on top.
  await editor.click(shared.x, shared.y)
  expect(await editor.selection()).toEqual([Over])
})

test('a double-click stops at an icon, and the next one goes into its paths', async () => {
  const { Card, home, path } = await editor.arrange([
    {
      ...box('Card', 300, 200, 100, 100),
      type: 'FRAME',
      holds: [
        {
          ...box('home', 96, 96, 40, 40),
          type: 'FRAME',
          pluginData: [{ pluginId: 'kalka', key: 'icon', value: '{"name":"lucide:home"}' }],
          holds: [{ ...box('path', 96, 96), fills: [solidPaint(0, 0, 0)] }]
        }
      ]
    }
  ])
  await editor.select(Card)
  await editor.doubleClick(188, 188)
  expect(await editor.selection()).toEqual([home])
  // A little apart, for it not to count as a third click.
  await editor.doubleClick(200, 188)
  expect(await editor.selection()).toEqual([path])
})
