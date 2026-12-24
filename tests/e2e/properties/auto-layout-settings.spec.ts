import { expect, test } from '@playwright/test'

import { usePanel } from '#tests/helpers/panel'

const bench = usePanel('/?test&no-rulers')

test.beforeEach(() => bench().canvas.clearCanvas())

/** Waits for the layers of the page to be drawn in place. */
const settled = () =>
  bench().page.evaluate(() => window.kalka?.test?.navigation?.waitForSettlement(10_000))

/** The `z-index` each child of the row draws with, first to last. */
async function childStacking(rowId: string, childIds: string[]) {
  return bench().page.evaluate(
    ({ row, children }) => {
      const doc = document.querySelector<HTMLIFrameElement>(
        `iframe[data-kalka-artboard="${row}"]`
      )?.contentDocument
      return children.map((id) => {
        const element = doc?.querySelector(`[data-kalka-id="${id}"]`)
        return element ? doc?.defaultView?.getComputedStyle(element).zIndex : undefined
      })
    },
    { row: rowId, children: childIds }
  )
}

test("Figma's advanced auto layout settings set strokes, stacking and baseline", async () => {
  const row = await bench().inspect({
    type: 'FRAME',
    name: 'Avatars',
    x: 40,
    y: 40,
    width: 200,
    height: 60,
    layoutMode: 'HORIZONTAL',
    itemSpacing: -16,
    children: ['A', 'B', 'C'].map((name) => ({ type: 'ELLIPSE', name, width: 40, height: 40 }))
  })
  const { childIds } = await bench().read(row, 'childIds')
  const stacking = () => childStacking(row, childIds)
  await settled()

  await bench().page.getByRole('button', { name: 'Advanced layout settings' }).click()
  const settings = bench().page.getByRole('dialog', { name: 'Advanced layout settings' })
  await settings.getByRole('button', { name: 'First on top' }).click()
  await expect.poll(stacking).toEqual(['3', '2', '1'])

  await settings.getByRole('button', { name: 'Included in layout' }).click()
  await settings.getByRole('checkbox', { name: 'Align text baseline' }).check()
  const flags = ['itemReverseZIndex', 'strokesIncludedInLayout', 'counterAxisAlign'] as const
  expect(await bench().read(row, ...flags)).toEqual({
    itemReverseZIndex: true,
    strokesIncludedInLayout: true,
    counterAxisAlign: 'BASELINE'
  })

  // One undo step each.
  await bench().page.keyboard.press('Escape')
  await bench().page.keyboard.press('ControlOrMeta+z')
  await bench().page.keyboard.press('ControlOrMeta+z')
  await bench().page.keyboard.press('ControlOrMeta+z')
  await expect.poll(stacking).toEqual(['auto', 'auto', 'auto'])
})

test('a grid child takes its place in its cell', async () => {
  const share = { sizing: 'FR' as const, value: 1 }
  const grid = await bench().inspect({
    type: 'FRAME',
    name: 'Gallery',
    x: 40,
    y: 40,
    width: 300,
    height: 200,
    layoutMode: 'GRID',
    gridTemplateColumns: [share, share],
    gridTemplateRows: [share],
    children: [{ type: 'RECTANGLE', name: 'Tile', width: 40, height: 40 }]
  })
  const [tile] = (await bench().read(grid, 'childIds')).childIds
  await bench().select(tile)
  await settled()

  await bench()
    .page.getByRole('group', { name: 'Alignment in cell' })
    .getByRole('button', { name: 'Align bottom, Align right' })
    .click()
  await expect
    .poll(() =>
      bench().page.evaluate(
        ({ grid, tile }) => {
          const doc = document.querySelector<HTMLIFrameElement>(
            `iframe[data-kalka-artboard="${grid}"]`
          )?.contentDocument
          const element = doc?.querySelector(`[data-kalka-id="${tile}"]`)
          const box = element?.getBoundingClientRect()
          const around = element?.parentElement?.getBoundingClientRect()
          return box && around && { right: box.right - around.x, bottom: box.bottom - around.y }
        },
        { grid, tile }
      )
    )
    .toEqual({ right: 150, bottom: 200 })
})
