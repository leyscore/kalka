import { expect, test, type Locator } from '@playwright/test'

import { inBothThemes, outline, PanelBench } from '#tests/helpers/panel'
import { propertyField, propertySection } from '#tests/helpers/properties'

test.use({ viewport: { width: 1280, height: 1200 } })

/**
 * Puts the text's letter spacing, fill and stroke on variables, then has each variable stand for
 * one the document lacks. Another variable of each type is there to take its place.
 */
function breakBindings(bench: PanelBench, text: string) {
  return bench.ask(({ editor, with: id }) => {
    const { graph } = editor
    const { defaultModeId, id: collection } = graph.createCollection('Typography')
    const paint = (r: number, g: number) => ({ r, g, b: 0, a: 1 })
    const tracking = graph.createVariable('Tracking/Missing alias', 'FLOAT', collection, 2)
    const color = graph.createVariable('Paint/Unavailable', 'COLOR', collection, paint(1, 0))
    graph.createVariable('Tracking/Replacement', 'FLOAT', collection, 6)
    graph.createVariable('Paint/Replacement', 'COLOR', collection, paint(0, 1))
    editor.bindVariable(id, 'letterSpacing', tracking.id)
    for (const path of ['fills/0/color', 'strokes/0/color']) editor.bindVariable(id, path, color.id)
    editor.updateVariableValue(tracking.id, defaultModeId, { aliasId: 'missing' })
    editor.updateVariableValue(color.id, defaultModeId, { aliasId: 'missing-color' })
  }, text)
}

inBothThemes((theme) => {
  test('a field whose variable is gone says so, and takes another', async ({ page }) => {
    const bench = await new PanelBench(page).open()
    const look = { text: 'Unavailable variable', fontSize: 24, letterSpacing: 2 }
    const text = await bench.shape('TEXT', [100, 100, 240, 80], { ...look, strokes: [outline()] })
    await breakBindings(bench, text)

    /** Detaches, undoes that, then follows `replacement` instead. */
    const recover = async (field: Locator, section: string, replacement: string) => {
      const pill = field.locator('[data-slot="pill"]')
      await expect(pill).toHaveAttribute('data-unresolved')
      await bench.detachVariable(field)
      await expect(pill).toHaveCount(0)
      await bench.undoAfter(section)
      await expect(pill).toHaveAttribute('data-unresolved')
      await bench.applyVariable(field, replacement)
      await expect(field).toContainText(replacement)
      await expect(pill).not.toHaveAttribute('data-unresolved')
    }

    const spacing = propertyField(page, 'letterSpacing')
    await expect(spacing).toContainText('Tracking/Missing alias')
    for (const name of ['Fill', 'Stroke']) {
      const paint = propertySection(page, name)
      await expect(paint.locator('[data-slot="pill"]')).toBeVisible()
      await expect(paint.locator('[data-property="opacity"]')).toContainText('100')
      if (theme === 'dark' && name === 'Fill')
        await expect(paint).toHaveScreenshot('unresolved-fill-dark.png')
      await recover(paint, name, 'Paint/Replacement')
    }
    await recover(spacing, 'Typography', 'Tracking/Replacement')
  })
})
