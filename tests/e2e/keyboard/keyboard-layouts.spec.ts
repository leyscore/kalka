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
