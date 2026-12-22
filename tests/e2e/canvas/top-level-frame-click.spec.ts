import { expect, test } from '@playwright/test'

import { clickDepthDriver } from '#tests/helpers/canvas/click-depth-driver'
import { pointAt, stateOf } from '#tests/helpers/editor/gesture'
import { useEditor, type Point } from '#tests/helpers/editor/session'

// As in Figma desktop 126: the gaps and the padding of an auto layout frame on the page belong to
// it. Those of a plain frame are background.

const editor = useEditor('/?test&no-chrome&no-rulers')
const scene = clickDepthDriver(() => editor.page)

const hovered = () => stateOf(editor, 'hoveredNodeId')
const further = ({ x, y }: Point): Point => ({ x: x + 60, y: y + 40 })

/** The two cards of the scene, and a point of each where they hold nothing. */
async function cards() {
  const { auto, plain } = await scene.cards()
  await editor.canvas.waitForRender()
  return {
    auto,
    plain,
    gap: await scene.at(auto, 100, 200),
    empty: await scene.at(plain, 100, 200)
  }
}

/** The layers of the nested scene, and the middle of the deepest one. */
async function nested() {
  const ids = await scene.nestedBoard()
  await editor.canvas.waitForRender()
  return { ...ids, middle: await scene.at(ids.label, 20, 20) }
}

test('the gap of an auto layout frame answers for the frame: hover, click and drag', async () => {
  const { auto, gap } = await cards()
  await pointAt(editor, gap)
  await expect.poll(hovered).toBe(auto)

  await editor.click(gap.x, gap.y)
  await expect.poll(() => editor.selection()).toEqual([auto])

  await editor.press('Escape')
  await editor.drag(gap, further(gap))
  await expect.poll(() => scene.position(auto)).toEqual({ x: 160, y: 140 })
  expect(await editor.selection()).toEqual([auto])
})

test('a button in an auto layout frame is picked over its frame', async () => {
  const { auto } = await cards()
  const [, button] = await scene.children(auto)
  const { x, y } = await scene.at(auto, 100, 108)
  await editor.click(x, y)
  await expect.poll(() => editor.selection()).toEqual([button])
})

test('the empty part of a plain frame is background: it is not hovered, picked or moved', async () => {
  const { plain, empty } = await cards()
  await pointAt(editor, empty)
  await editor.canvas.waitForRender()
  expect(await hovered()).toBeNull()

  await editor.click(empty.x, empty.y)
  expect(await editor.selection()).toEqual([])

  await editor.drag(empty, further(empty))
  expect(await scene.position(plain)).toEqual({ x: 400, y: 100 })
})

test('clicking the same point again goes one layer deeper each time', async () => {
  const { grid, cell, label, middle } = await nested()
  for (const next of [grid, cell, label]) {
    await editor.click(middle.x, middle.y)
    await expect.poll(() => editor.selection()).toEqual([next])
    // Two clicks closer than this are a double-click, which goes a layer deeper by itself.
    await editor.page.waitForTimeout(600)
  }
})

test('Cmd shows the deepest layer under the pointer for as long as it is held', async () => {
  const { grid, label, middle } = await nested()
  await pointAt(editor, middle)
  await expect.poll(hovered).toBe(grid)
  await editor.page.keyboard.down('Meta')
  await expect.poll(hovered).toBe(label)
  await editor.page.keyboard.up('Meta')
  await expect.poll(hovered).toBe(grid)
})
