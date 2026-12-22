import { expect, test } from '@playwright/test'

import { inBothThemes, PanelBench } from '#tests/helpers/panel'
import { propertyField } from '#tests/helpers/properties'

test.use({ viewport: { width: 1280, height: 1200 } })

inBothThemes(() => {
  test('letter spacing is put on a variable, typed over, undone, and detached', async ({
    page
  }) => {
    const bench = await new PanelBench(page).open()
    const look = { text: 'Tracking review', fontSize: 24, letterSpacing: 2 }
    const text = await bench.shape('TEXT', [100, 100, 240, 80], look)
    const field = propertyField(page, 'letterSpacing')
    const input = page.getByRole('spinbutton', { name: 'Letter spacing', exact: true })
    await expect(field).toContainText('px')

    const name = 'Typography/Tracking/Comfortable'
    await bench.extractVariable(field, 'Create number variable from 2', name)
    await expect(field).toHaveAttribute('data-bound')
    await input.focus()
    await expect(field).toHaveAttribute('data-bound')

    await bench.type(input, '3')
    await expect.poll(() => bench.read(text, 'letterSpacing')).toEqual({ letterSpacing: 3 })
    await expect(field).not.toHaveAttribute('data-bound')
    await bench.undoAfter('Typography')
    await expect(field).toHaveAttribute('data-bound')
    await bench.detachVariable(field)
    await expect(field).not.toHaveAttribute('data-bound')
  })
})
