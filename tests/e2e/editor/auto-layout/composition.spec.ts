import { expect, test } from '@playwright/test'

import type { SceneNode } from '@kalka/scene-graph'

import { evenPadding, place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { propertySection } from '#tests/helpers/properties'

const editor = useEditor()

/** Changes a layer while the panel shows it, as an agent working on it does. */
async function change(id: string, fields: Partial<SceneNode>) {
  await editor.page.evaluate(
    ([layer, next]) => window.kalka?.getStore?.()?.updateNode(layer, next),
    [id, fields] as const
  )
  await editor.canvas.waitForRender()
}

for (const theme of ['light', 'dark']) {
  test(`auto-layout spacing compositions in ${theme}`, async () => {
    const path = '/src/app/shell/theme.ts'
    await editor.page.evaluate(
      async ([module, mode]) => (await import(module)).useAppTheme().setTheme(mode),
      [path, theme]
    )
    const { Stack } = await editor.arrange([
      {
        type: 'FRAME',
        name: 'Stack',
        ...place(100, 100, 320, 240),
        layoutMode: 'VERTICAL',
        itemSpacing: 16,
        ...evenPadding(24)
      }
    ])
    await editor.select(Stack)

    // The four paddings part, the gap turns automatic, then the stack becomes a wrapping row.
    const paddings = { paddingTop: 12, paddingRight: 16, paddingBottom: 24, paddingLeft: 32 }
    await change(Stack, { primaryAxisAlign: 'SPACE_BETWEEN', ...paddings })
    await change(Stack, {
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'WRAP',
      primaryAxisAlign: 'MIN',
      counterAxisSpacing: 8
    })
    await expect(propertySection(editor.page, 'Auto layout')).toHaveScreenshot(
      `auto-layout-wrap-${theme}.png`
    )
  })
}
