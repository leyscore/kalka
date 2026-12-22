import { expect, test as base } from '@playwright/test'

import type { ConstraintType } from '@kalka/scene-graph'

import { expectDefined } from '#tests/helpers/assert'
import { PanelBench } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

/** A 100 × 100 frame with a layer in its top left corner, selected, and one pinned right. */
interface Pinned {
  bench: PanelBench
  frame: string
  corner: string
  pinned: string
}

const test = base.extend<{ scene: Pinned }>({
  scene: async ({ page }, use) => {
    const bench = await new PanelBench(page).open('/?test&no-rulers')
    const child = { type: 'RECTANGLE' as const, width: 20, height: 20 }
    const [frame] = await bench.sketch({
      type: 'FRAME',
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      children: [
        { ...child, x: 10, y: 10 },
        { ...child, x: 70, y: 70, horizontalConstraint: 'MAX' }
      ]
    })
    const [corner, pinned] = (await bench.read(frame, 'childIds')).childIds
    await bench.select(corner)
    await use({ bench, frame, corner, pinned })
  }
})

const constraints = ({ bench }: Pinned) => propertySection(bench.page, 'Constraints')
const horizontal = (scene: Pinned) =>
  constraints(scene).getByRole('combobox', { name: 'Horizontal constraint' })

/** Waits for how the two layers follow the frame's width. */
async function expectFollowing(
  { bench, corner, pinned }: Pinned,
  ...expected: [ConstraintType, ConstraintType]
) {
  await expect
    .poll(async () => {
      const layers = await bench.readAll([corner, pinned], 'horizontalConstraint')
      return layers.map((layer) => layer.horizontalConstraint)
    })
    .toEqual(expected)
}

test('shows constraints only for eligible frame children', async ({ scene }) => {
  await expect(constraints(scene)).toBeVisible()
  await scene.bench.select(scene.frame)
  await expect(constraints(scene)).toBeHidden()
})

test('pin diagram and selects update constraint state', async ({ scene }) => {
  const pin = (name: string) => constraints(scene).getByRole('button', { name, exact: true })
  await expect(pin('Left')).toHaveAttribute('aria-pressed', 'true')
  await pin('Right').click()
  await expectFollowing(scene, 'MAX', 'MAX')
  // Shift adds the side to the one already pinned.
  await pin('Left').click({ modifiers: ['Shift'] })
  await expectFollowing(scene, 'STRETCH', 'MAX')
  await scene.bench.choose(horizontal(scene), 'Scale')
  await expectFollowing(scene, 'SCALE', 'MAX')
})

test('multi-selection constraint changes undo in one step', async ({ scene }) => {
  await scene.bench.select(scene.corner, scene.pinned)
  await expect(horizontal(scene)).toContainText('Mixed')
  await scene.bench.choose(horizontal(scene), 'Center')
  await expectFollowing(scene, 'CENTER', 'CENTER')
  await scene.bench.canvas.undo()
  await expectFollowing(scene, 'MIN', 'MAX')
})

test('resizing a frame applies child constraints', async ({ scene }) => {
  const { bench, frame, pinned } = scene
  const { page } = bench
  await bench.select(frame)
  // Its bottom right corner, on the canvas.
  const corner = await bench.ask(({ editor, with: id }) => {
    const { x, y } = editor.graph.getAbsolutePosition(id)
    const { panX, panY, zoom } = editor.state
    return { x: (x + 100) * zoom + panX, y: (y + 100) * zoom + panY }
  }, frame)
  const canvas = expectDefined(await page.getByTestId('canvas-element').boundingBox(), 'canvas')
  const grip = { x: canvas.x + corner.x, y: canvas.y + corner.y }
  await page.mouse.move(grip.x, grip.y)
  await page.mouse.down()
  await page.mouse.move(grip.x + 100, grip.y, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await bench.read(pinned, 'x')).x).toBeGreaterThan(150)
})
