import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test')

async function rectangleCount() {
  return editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    return [...store.graph.nodes.values()].filter((node) => node.type === 'RECTANGLE').length
  })
}

/**
 * Presses the shortcut modifier with a key as a keyboard layout reports it. Playwright types with
 * a US layout, so another layout's key is dispatched with its own `key` and `code`, as Chromium
 * sends it: the Z of an AZERTY keyboard is `key: 'z'` at `code: 'KeyW'`.
 */
async function pressWithLayout(key: string, code: string) {
  await editor.page.evaluate(
    ({ key, code }) => {
      const mac = navigator.platform.startsWith('Mac')
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          code,
          ctrlKey: !mac,
          metaKey: mac,
          bubbles: true,
          cancelable: true
        })
      )
    },
    { key, code }
  )
}

for (const [layout, code] of [
  ['QWERTY', 'KeyZ'],
  ['AZERTY', 'KeyW'],
  ['QWERTZ', 'KeyY']
] as const) {
  test(`the Z of a ${layout} keyboard undoes`, async () => {
    await editor.canvas.drawRect(120, 120, 120, 90)
    await expect.poll(rectangleCount).toBe(1)

    await pressWithLayout('z', code)
    await expect.poll(rectangleCount).toBe(0)
  })
}

test('the minus of a QWERTZ keyboard zooms out without opening the shortcuts', async () => {
  const zoom = () => editor.page.evaluate(() => window.kalka?.getStore?.().state.zoom)
  await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    store.state.zoom = 1
  })
  await expect.poll(zoom).toBe(1)
  // QWERTZ types - on the key a US keyboard has / on.
  await pressWithLayout('-', 'Slash')
  await expect.poll(zoom).toBeLessThan(1)
  await expect(editor.page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveCount(0)
})

test('a size typed with a decimal comma keeps its decimals', async () => {
  const id = await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const id = store.createShape('RECTANGLE', 100, 100, 180, 120)
    store.select([id])
    return id
  })
  const section = editor.page.getByRole('region', { name: 'Layout', exact: true })
  const width = section.getByRole('spinbutton', { name: 'Width' }).first()
  await width.focus()
  await width.fill('12,5')
  await width.press('Enter')
  await expect
    .poll(() =>
      editor.page.evaluate((id) => window.kalka?.getStore?.().graph.getNode(id)?.width, id)
    )
    .toBe(12.5)
})
