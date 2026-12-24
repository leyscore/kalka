import { expect, test } from '@playwright/test'

import { lightUp, stateOf, whileDragging } from '#tests/helpers/editor/gesture'
import { box } from '#tests/helpers/editor/layout'
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture, TO_THE_PIXEL } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'
import { textLayer } from '#tests/helpers/editor/text'

/** A corner resizes up to the first distance from it, and turns the layer up to the second. */
const RESIZES_WITHIN = 6
const TURNS_WITHIN = 16

const WHITE = [solidPaint(1, 1, 1)]

const editor = useEditor('/?test&no-chrome&no-rulers')

const picture = () => editor.canvas.screenshotCanvasRegion()

/** Shows a layer turned, as while its corner is held; `null` is letting go without turning it. */
async function holdTurned(id: string, angle: number | null) {
  const store = await editorStore(editor.page)
  await store.evaluate(
    (open, turn) => open.setRotationPreview(turn),
    angle === null ? null : { nodeId: id, angle }
  )
  await store.dispose()
  await editor.canvas.waitForRender()
}

/** A selected card of two texts and a green button, which the pointer is over. */
async function selectedCard(rotation: number) {
  const { Typography, Button } = await editor.arrange([
    {
      ...box('Typography', 300, 120, 140, 140),
      type: 'FRAME',
      rotation,
      cornerRadius: 16,
      fills: WHITE,
      strokes: [],
      holds: [
        textLayer('Heading', {
          x: 24,
          y: 20,
          width: 120,
          height: 32,
          fontSize: 22,
          fontWeight: 700,
          textAutoResize: 'WIDTH_AND_HEIGHT'
        }),
        textLayer('The quick brown fox jumps.', {
          x: 24,
          y: 62,
          width: 220,
          height: 24,
          fontSize: 14,
          textAutoResize: 'WIDTH_AND_HEIGHT'
        }),
        {
          ...box('Button', 56, 40, 210, 28),
          cornerRadius: 10,
          fills: [solidPaint(0.42, 0.78, 0.58)]
        }
      ]
    }
  ])
  await editor.select(Typography)
  await lightUp(editor, Button)
  return Typography
}

test('the name and size of a turned frame turn with it, and stay put when an edit starts', async () => {
  await selectedCard(18)
  const settled = await picture()
  const store = await editorStore(editor.page)
  const endEdit = await store.evaluateHandle((open) => open.beginInteractiveEdit())
  try {
    await editor.canvas.waitForRender()
    expect((await picture()).equals(settled)).toBe(true)
  } finally {
    await endEdit.evaluate((end) => end())
  }
  await expectPicture(editor, 'rotated-frame-selection-labels', TO_THE_PIXEL)
})

test('they turn while the corner is still held', async () => {
  await holdTurned(await selectedCard(0), 28)
  await expectPicture(editor, 'rotated-frame-selection-labels-preview', TO_THE_PIXEL)
})

test('the light around a layer follows the turn of the frame it is in', async () => {
  await selectedCard(28)
  await expectPicture(editor, 'rotated-frame-child-hover-highlight', TO_THE_PIXEL)
})

test('a frame in a turned section looks the same held and let go', async () => {
  const store = await editorStore(editor.page)
  // Drawn rather than arranged: a section gets its colors from the tool.
  const section = await store.evaluate((open) => open.createShape('SECTION', 140, 140, 500, 350))
  await editor.change(section, { name: 'Rotated section', rotation: 25 })
  const frame = await store.evaluate(
    (open, [parent, fields]) => open.graph.createNode('FRAME', parent, fields).id,
    [section, { ...box('Nested frame', 220, 120, 100, 100), type: 'FRAME', fills: WHITE }] as const
  )
  await editor.select(frame)
  await holdTurned(frame, -55)
  await expectPicture(editor, 'nested-frame-rotation-preview', TO_THE_PIXEL)

  const held = await picture()
  await editor.change(frame, { rotation: -55 })
  await holdTurned(frame, null)
  expect((await picture()).equals(held)).toBe(true)
})

for (const degrees of [-32, 32]) {
  test(`a corner dragged ${degrees}° turns the frame, which stays where it is let go`, async () => {
    const { Frame } = await editor.arrange([
      { ...box('Frame', 300, 180, 240, 220), type: 'FRAME', fills: WHITE }
    ])
    await editor.select(Frame)
    await editor.canvas.waitForRender()
    const rotation = async () => (await editor.layer(Frame)).rotation

    // Between the two distances, off the top left corner; then around the middle of the frame.
    const off = (RESIZES_WITHIN + TURNS_WITHIN) / 2 / Math.SQRT2
    const [middle, reach] = [
      { x: 390, y: 310 },
      { x: -150 - off, y: -90 - off }
    ]
    const turned = (angle: number) => {
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
      return {
        x: middle.x + reach.x * cos - reach.y * sin,
        y: middle.y + reach.x * sin + reach.y * cos
      }
    }

    const { angle, shown } = await whileDragging(
      editor,
      turned(0),
      turned((degrees * Math.PI) / 180),
      async () => {
        expect(await rotation()).toBe(0)
        const preview = await stateOf(editor, 'rotationPreview')
        expect(preview?.nodeId).toBe(Frame)
        await expectPicture(editor, `frame-held-rotation-${degrees}`, TO_THE_PIXEL)
        return { angle: preview?.angle ?? 0, shown: await picture() }
      }
    )
    // The pointer stops on whole pixels, so the angle is only near the one aimed at.
    expect(Math.abs(angle - degrees)).toBeLessThan(1)
    expect((await picture()).equals(shown)).toBe(true)

    await editor.press('Mod+z')
    expect(await rotation()).toBe(0)
    await editor.press('Mod+Shift+z')
    expect(await rotation()).toBe(angle)
  })
}
