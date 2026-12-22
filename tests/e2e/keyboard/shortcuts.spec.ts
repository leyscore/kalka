import { expect, test } from '@playwright/test'

import { boxOf, useEditor, type LayerPlan } from '#tests/helpers/editor/session'

const editor = useEditor()

/** Two squares side by side, the second above the first in the stack. */
const TWO_SQUARES: LayerPlan[] = [
  { type: 'RECTANGLE', name: 'Lower', x: 300, y: 200, width: 60, height: 60 },
  { type: 'RECTANGLE', name: 'Upper', x: 400, y: 200, width: 60, height: 60 }
]

async function stack() {
  return (await editor.layers()).map((layer) => layer.name)
}

async function zoom() {
  return (await editor.view()).zoom
}

test.describe('tool switching', () => {
  const tools = {
    V: 'SELECT',
    R: 'RECTANGLE',
    O: 'ELLIPSE',
    F: 'FRAME',
    T: 'TEXT',
    L: 'LINE',
    P: 'PEN',
    H: 'HAND',
    S: 'SECTION'
  }
  for (const [key, tool] of Object.entries(tools)) {
    test(`${key} → ${tool}`, async () => {
      // From another tool, so the key itself has to make the change.
      await editor.press(key === 'R' ? 'o' : 'r')
      await editor.press(key.toLowerCase())
      expect((await editor.view()).tool).toBe(tool)
    })
  }
})

test.describe('selection shortcuts', () => {
  test('⌘A selects all', async () => {
    const { Lower, Upper } = await editor.arrange(TWO_SQUARES)
    await editor.press('Mod+a')
    expect((await editor.selection()).toSorted()).toEqual([Lower, Upper].toSorted())
  })

  test('⌘R starts inline rename for one layer', async () => {
    const { Lower } = await editor.arrange(TWO_SQUARES)
    await editor.select(Lower)
    await editor.press('Mod+r')

    // The keys go to the name at once, with no click in the field.
    await expect(editor.page.getByTestId('layers-item-input')).toBeFocused()
    await editor.press('Mod+a')
    await editor.page.keyboard.type('Renamed rectangle')
    await editor.press('Enter')
    await expect.poll(stack).toEqual(['Renamed rectangle', 'Upper'])
  })

  test('⌘R opens bulk rename for multiple layers', async () => {
    const { Lower, Upper } = await editor.arrange([
      ...TWO_SQUARES,
      { type: 'ELLIPSE', name: 'Bystander', x: 500, y: 200, width: 60, height: 60 }
    ])
    await editor.select(Lower, Upper)
    await editor.press('Mod+r')

    const dialog = editor.page.getByRole('dialog', { name: 'Rename 2 layers' })
    await dialog.getByLabel('Rename to').fill('Layer $n')
    await dialog.getByRole('button', { name: 'Rename', exact: true }).click()
    await expect(dialog).toBeHidden()
    expect(await stack()).toEqual(['Layer 1', 'Layer 2', 'Bystander'])
  })

  test('Escape clears selection and resets to SELECT tool', async () => {
    const { Lower } = await editor.arrange(TWO_SQUARES)
    await editor.select(Lower)
    await editor.press('r', 'Escape')
    expect((await editor.view()).tool).toBe('SELECT')
    await editor.press('Escape')
    expect(await editor.selection()).toEqual([])
  })

  test('Backspace deletes selected', async () => {
    const { Lower } = await editor.arrange(TWO_SQUARES)
    await editor.select(Lower)
    await editor.press('Backspace')
    expect(await stack()).toEqual(['Upper'])
  })
})

test.describe('z-order shortcuts', () => {
  test('] brings to front', async () => {
    const { Lower } = await editor.arrange(TWO_SQUARES)
    await editor.select(Lower)
    await editor.press(']')
    expect(await stack()).toEqual(['Upper', 'Lower'])
  })

  test('[ sends to back', async () => {
    const { Upper } = await editor.arrange(TWO_SQUARES)
    await editor.select(Upper)
    await editor.press('[')
    expect(await stack()).toEqual(['Upper', 'Lower'])
  })
})

test('⌘G groups the selection and ⌘⇧G gives the layers back', async () => {
  const { Lower, Upper } = await editor.arrange(TWO_SQUARES)
  await editor.select(Lower, Upper)

  await editor.press('Mod+g')
  const layers = await editor.layers()
  expect(layers).toHaveLength(1)
  expect(layers[0]).toMatchObject({ type: 'GROUP', childIds: [Lower, Upper] })

  await editor.press('Mod+Shift+g')
  expect(await stack()).toEqual(['Lower', 'Upper'])
})

test('⌘\\ toggles UI visibility', async () => {
  const layersPanel = editor.page.getByTestId('layers-panel')
  await expect(layersPanel).toBeVisible()
  await editor.press('Mod+\\')
  await expect(layersPanel).toBeHidden()
  await editor.press('Mod+\\')
  await expect(layersPanel).toBeVisible()
})

test('⌘D duplicates selection', async () => {
  const { Lower } = await editor.arrange(TWO_SQUARES)
  await editor.select(Lower)
  await editor.press('Mod+d')

  const copy = await editor.selected()
  expect(copy.id).not.toBe(Lower)
  expect(copy).toMatchObject({ type: 'RECTANGLE', width: 60, height: 60 })
  expect(await editor.layers()).toHaveLength(3)
})

test.describe('opacity shortcuts', () => {
  const opacity = async () => (await editor.selected()).opacity

  test.beforeEach(async () => {
    const { Lower } = await editor.arrange(TWO_SQUARES)
    await editor.select(Lower)
  })

  test('combines digits and undoes them as one interaction', async () => {
    await editor.press('2', '8')
    expect(await opacity()).toBe(0.28)
    await editor.press('Mod+z')
    expect(await opacity()).toBe(1)
    await editor.press('Mod+Shift+z')
    expect(await opacity()).toBe(0.28)
  })

  test('maps 0 to 100% and 00 to 0%', async () => {
    await editor.press('5')
    expect(await opacity()).toBe(0.5)

    // Another layer, so the zeros start a number of their own.
    const [, upper] = await editor.layers()
    await editor.page.evaluate(
      (id) => window.kalka?.getStore?.()?.updateNode(id, { opacity: 0.5 }),
      upper.id
    )
    await editor.select(upper.id)
    await editor.press('0')
    expect(await opacity()).toBe(1)
    await editor.press('0')
    expect(await opacity()).toBe(0)
  })

  test('does not consume shifted digits or NumLock-off navigation keys', async () => {
    await editor.press('5', 'Shift+1')
    expect(await opacity()).toBe(0.5)

    // Numpad 1 with NumLock off is End, which Playwright cannot press.
    const leftToTheBrowser = await editor.page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'End',
          code: 'Numpad1',
          bubbles: true,
          cancelable: true
        })
      )
    )
    expect(leftToTheBrowser).toBe(true)
    expect(await opacity()).toBe(0.5)
  })
})

test.describe('zoom shortcuts', () => {
  /** Presses keys and tells whether the app kept the browser from zooming the page itself. */
  async function pressKeepingBrowserStill(keys: string) {
    const seen = await editor.page.evaluateHandle(() => {
      const events: { prevented: boolean; shift: boolean }[] = []
      // On the window's bubble phase, so after the app's own handlers.
      window.addEventListener('keydown', function watch(event) {
        if (['Control', 'Meta', 'Shift'].includes(event.key)) return
        window.removeEventListener('keydown', watch)
        events.push({ prevented: event.defaultPrevented, shift: event.shiftKey })
      })
      return events
    })
    await editor.press(keys)
    const events = await seen.jsonValue()
    await seen.dispose()
    return events
  }

  test('⌘=, ⌘+ and ⌘- zoom the canvas and prevent browser defaults', async () => {
    expect(await pressKeepingBrowserStill('Mod+Equal')).toEqual([{ prevented: true, shift: false }])
    const once = await zoom()
    expect(once).toBeGreaterThan(1)

    expect(await pressKeepingBrowserStill('Mod+Shift+Equal')).toEqual([
      { prevented: true, shift: true }
    ])
    const twice = await zoom()
    expect(twice).toBeGreaterThan(once)

    expect(await pressKeepingBrowserStill('Mod+Minus')).toEqual([{ prevented: true, shift: false }])
    expect(await zoom()).toBeLessThan(twice)
  })

  test('Figma plus and minus shortcuts zoom around the active canvas center', async () => {
    await editor.page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      store?.splitPane(store.activePaneId.value, 'horizontal')
    })
    const active = editor.page.locator('[data-active-pane="true"]')
    const other = editor.page.locator('[data-active-pane="false"]')
    await expect(other).toHaveCount(1)

    // Unequal halves, so the center of the whole canvas area would be the wrong one.
    const handle = await boxOf(editor.page.locator('[data-split-id]').first())
    const middle = handle.y + handle.height / 2
    await editor.page.mouse.move(handle.x, middle)
    await editor.page.mouse.down()
    await editor.page.mouse.move(handle.x + 100, middle)
    await editor.page.mouse.up()
    const pane = await boxOf(active)
    expect(pane.width).toBeLessThan((await boxOf(other)).width)

    /** The point of the page under the middle of the active pane. */
    const underTheMiddle = async () => {
      const { zoom: scale, panX, panY } = await editor.view()
      return { x: (pane.width / 2 - panX) / scale, y: (pane.height / 2 - panY) / scale }
    }
    const before = await underTheMiddle()
    await editor.press('Shift+Equal')
    const zoomedIn = await zoom()
    const after = await underTheMiddle()
    expect(zoomedIn).toBeGreaterThan(1)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)

    await editor.press('Minus')
    expect(await zoom()).toBeLessThan(zoomedIn)

    const otherId = await other.getAttribute('data-pane-id')
    await editor.page.evaluate((id) => window.kalka?.getStore?.()?.closePane(id ?? ''), otherId)
    await expect(editor.page.locator('[data-active-pane]')).toHaveCount(1)
  })

  for (const [title, keys] of [
    ['⌘0 zooms to 100%', 'Mod+0'],
    ['⇧0 zooms to 100%, as in Figma', 'Shift+Digit0']
  ]) {
    test(title, async () => {
      await editor.lookAt({ zoom: 2 })
      await editor.press(keys)
      await expect.poll(zoom).toBe(1)
    })
  }

  for (const [title, keys] of [
    ['⌘1 zooms to fit', 'Mod+1'],
    ['⇧1 zooms to fit (same as ⌘1)', 'Shift+1']
  ]) {
    test(title, async () => {
      // Wider than the window: only a zoom below 100 % shows both ends.
      await editor.arrange([
        { type: 'RECTANGLE', name: 'Left end', x: -2000, y: 0, width: 100, height: 100 },
        { type: 'RECTANGLE', name: 'Right end', x: 2000, y: 0, width: 100, height: 100 }
      ])
      await editor.press(keys)
      await expect.poll(zoom).toBeLessThan(1)
      const area = await boxOf(editor.canvas.canvas)
      await expect.poll(async () => (await editor.spot(-2000, 0)).x).toBeGreaterThanOrEqual(area.x)
      expect((await editor.spot(2100, 0)).x).toBeLessThanOrEqual(area.x + area.width)
    })
  }

  for (const [title, keys] of [
    ['⌘2 zooms to selection', 'Mod+2'],
    ['⇧2 zooms to selection (same as ⌘2)', 'Shift+2']
  ]) {
    test(title, async () => {
      const { Upper } = await editor.arrange(TWO_SQUARES)
      await editor.select(Upper)
      await editor.press(keys)

      // The small square fills the view, as in Figma, past 100%, once the zoom has glided there.
      await expect.poll(zoom).toBeGreaterThan(1)
      const area = await boxOf(editor.canvas.canvas)
      await expect
        .poll(async () => Math.abs((await editor.spot(430, 230)).x - (area.x + area.width / 2)))
        .toBeLessThan(area.width / 4)
    })
  }
})

test('⌘Z undoes the last action and ⌘⇧Z redoes it', async () => {
  const drawn = await editor.draw('r', 300, 200, 60, 60)
  await editor.press('Mod+z')
  expect(await editor.layers()).toEqual([])
  await editor.press('Mod+Shift+z')
  expect(await editor.layers()).toMatchObject([
    { id: drawn.id, x: drawn.x, y: drawn.y, width: 60, height: 60 }
  ])
})

test('⇧A toggles auto-layout on frame', async () => {
  const { Card } = await editor.arrange([
    { type: 'FRAME', name: 'Card', x: 300, y: 200, width: 200, height: 200 }
  ])
  const layoutMode = async () => (await editor.layer(Card)).layoutMode
  expect(await layoutMode()).toBe('NONE')
  await editor.select(Card)
  await editor.press('Shift+a')
  expect(await layoutMode()).toBe('VERTICAL')
  await editor.press('Shift+a')
  expect(await layoutMode()).toBe('NONE')
})
