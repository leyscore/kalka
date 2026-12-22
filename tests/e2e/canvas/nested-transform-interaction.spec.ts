import { expect, test } from '@playwright/test'

import {
  ROTATION_HANDLE_DISTANCE,
  SECTION_CORNER_RADIUS,
  SECTION_DEFAULT_FILLS,
  SECTION_DEFAULT_STROKE
} from '@kalka/core/constants'

import { pointAt, stateOf } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { useEditor, type Point } from '#tests/helpers/editor/session'
import { applyFixtureTransform, nestedGeometryData } from '#tests/helpers/geometry'

const editor = useEditor('/?test&no-chrome&no-rulers')

/** A point turned by some degrees around another. */
function turned(point: Point, around: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180
  const [right, down] = [point.x - around.x, point.y - around.y]
  return {
    x: around.x + right * Math.cos(angle) - down * Math.sin(angle),
    y: around.y + right * Math.sin(angle) + down * Math.cos(angle)
  }
}

for (const [mirrored, flipX, flipY] of [
  ['neither mirrored', false, false],
  ['the frame mirrored', false, true],
  ['the section mirrored', true, false],
  ['both mirrored', true, true]
] as const) {
  test(`a frame turns inside a turned section, ${mirrored}, and Escape puts it back`, async () => {
    const { section, frame } = nestedGeometryData(flipX, flipY)
    const { [frame.name]: id } = await editor.arrange([
      {
        ...section,
        fills: [SECTION_DEFAULT_FILLS.dark],
        strokes: [SECTION_DEFAULT_STROKE],
        cornerRadius: SECTION_CORNER_RADIUS,
        holds: [
          {
            ...frame,
            fills: [solidPaint(1, 1, 1)],
            holds: [
              {
                ...box('Asymmetric content', 70, 30, 15, 14),
                cornerRadius: 6,
                fills: [solidPaint(0.85, 0.25, 0.3)]
              }
            ]
          }
        ]
      }
    ])
    await editor.select(id)

    const onPage = (x: number, y: number) =>
      applyFixtureTransform(section, applyFixtureTransform(frame, { x, y }))
    const middle = frame.width / 2
    // The handle stands over the frame on screen, which is under it once one of the two is upside
    // down.
    const above = section.flipY === frame.flipY
    const handle = onPage(
      middle,
      above ? -ROTATION_HANDLE_DISTANCE : frame.height + ROTATION_HANDLE_DISTANCE
    )
    const target = turned(handle, onPage(middle, frame.height / 2), 30)
    const grab = async () => {
      await editor.page.mouse.down()
      await pointAt(editor, target, 8)
      await editor.canvas.waitForRender()
      return stateOf(editor, 'rotationPreview')
    }
    const rotation = async () => (await editor.layer(id)).rotation
    const picture = () => editor.canvas.screenshotCanvasRegion()

    await pointAt(editor, handle)
    await editor.canvas.waitForRender()
    const before = await picture()
    try {
      const held = await grab()
      expect(held?.nodeId).toBe(id)
      const clockwise = (held?.angle ?? frame.rotation) - frame.rotation
      expect(Math.sign(clockwise)).toBe(flipX === flipY ? 1 : -1)
      expect(await rotation()).toBe(frame.rotation)
      expect(await picture()).toMatchSnapshot(`nested-transform-${flipX}-${flipY}-held.png`, {
        maxDiffPixelRatio: 0,
        threshold: 0
      })

      await editor.press('Escape')
      await editor.canvas.waitForRender()
      expect(await stateOf(editor, 'rotationPreview')).toBeNull()
      expect(await editor.selection()).toEqual([id])
      await editor.page.mouse.up()
      // The pointer goes back too, for it lights up what it is over.
      await pointAt(editor, handle)
      await editor.canvas.waitForRender()
      expect((await picture()).equals(before)).toBe(true)

      const kept = (await grab())?.angle
      await editor.page.mouse.up()
      await editor.canvas.waitForRender()
      expect(kept).not.toBe(frame.rotation)
      expect(await rotation()).toBe(kept)
      await editor.press('Mod+z')
      await expect.poll(rotation).toBe(frame.rotation)
      await editor.press('Mod+Shift+z')
      await expect.poll(rotation).toBe(kept)
    } finally {
      await editor.page.mouse.up()
    }
  })
}
