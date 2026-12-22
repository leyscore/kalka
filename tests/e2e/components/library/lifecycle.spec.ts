import { expect, test, type Page } from '@playwright/test'

import { variant, variantProperty } from '#tests/helpers/editor/components'
import { answerOpenDialog, answerSaveDialog, savedFile } from '#tests/helpers/editor/files'
import { place } from '#tests/helpers/editor/layout'
import { LibraryDesk } from '#tests/helpers/editor/libraries'
import { openEditor, type EditorSession } from '#tests/helpers/editor/session'
import { textLayer } from '#tests/helpers/editor/text'
import { propertySection } from '#tests/helpers/properties'

/** Libraries stay in the browser, so each story has a browser of its own. */
async function openDesk(page: Page) {
  const editor = await openEditor(page)
  return { editor, desk: new LibraryDesk(editor) }
}

async function saveAs(editor: EditorSession, file: string) {
  await answerSaveDialog(editor.page, file)
  await editor.press('Mod+Shift+s')
  await expect.poll(async () => (await savedFile(editor.page, file)).size).toBeGreaterThan(0)
}

/** Saves the document to a new file, then opens that file in an app started again. */
async function saveAndReopen(editor: EditorSession, file: string) {
  const { page } = editor
  await saveAs(editor, file)
  await page.reload()
  await editor.canvas.waitForInit()
  expect(await editor.layers()).toEqual([])
  await answerOpenDialog(page, file)
  await editor.press('Mod+o')
  await expect.poll(() => editor.layers().then((layers) => layers.length)).toBeGreaterThan(0)
}

test('preserves source publication identity across FIG save and reopen', async ({ page }) => {
  const { editor, desk } = await openDesk(page)
  await editor.arrange([
    {
      type: 'COMPONENT',
      name: 'Source button',
      componentKey: 'source-button',
      ...place(0, 0, 80, 32)
    }
  ])
  await desk.publishAs('source-lifecycle', 'Source lifecycle')
  const firstRevision = await desk.publishedRevision()

  await saveAndReopen(editor, 'source.fig')
  // The file still knows which library it is, and that nothing changed since.
  const { publishDialog: dialog } = desk
  await desk.openPublish()
  await expect(dialog.getByLabel('Library ID')).toHaveValue('source-lifecycle')
  await expect(dialog.getByLabel('Library ID')).toBeDisabled()
  await expect(dialog.getByText('No asset changes')).toBeVisible()
  await editor.press('Escape')
  await expect(dialog).toBeHidden()
  await desk.closeManager()

  const [button] = await editor.layers()
  await editor.change(button.id, { width: 144, name: 'Source button updated' })
  await desk.openPublish()
  await expect(dialog.getByLabel('Source button updated')).toBeChecked()
  // The same asset, changed: not a new one beside a removed one.
  await expect(dialog.getByText('Modified')).toBeVisible()
  await desk.confirmPublish()
  expect(await desk.publishedRevision()).not.toBe(firstRevision)
  editor.expectNoCrash()
})

test('a document never published starts without the library ID of the last one', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  const addComponent = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('Kalka store not initialized')
      store.graph.createNode('COMPONENT', store.state.currentPageId, { name: 'Badge' })
    })
  const publish = page.getByRole('dialog').filter({ hasText: 'Publish library' })
  const libraryId = publish.getByLabel('Library ID')
  const startPublishing = async () => {
    await openAssets(page)
    await openLibraries(page)
    await page.getByRole('button', { name: 'Publish library' }).click()
  }

  await addComponent()
  await startPublishing()
  await libraryId.fill('badges')
  await publish.getByLabel('Library name').fill('Badges')
  await publish.getByRole('button', { name: 'Publish library' }).click()
  await expect(libraryId).toBeHidden()
  await page.keyboard.press('Escape')

  await page.getByTestId('tabbar-new').click()
  await canvas.waitForInit()
  await addComponent()
  await startPublishing()
  await expect(libraryId).toBeEnabled()
  await expect(libraryId).toHaveValue('')
})

test('publishes, consumes, saves, and reopens a multidimensional library instance offline', async ({
  page
}) => {
  const { editor, desk } = await openDesk(page)
  const sizes = { Small: { width: 96, height: 32 }, Large: { width: 144, height: 48 } }
  const tones = ['Neutral', 'Brand']
  await editor.arrange([
    {
      type: 'COMPONENT_SET',
      name: 'Button',
      ...place(0, 0, 320, 160),
      componentPropertyDefinitions: [
        variantProperty('Size', Object.keys(sizes)),
        variantProperty('Tone', tones)
      ],
      holds: Object.entries(sizes).flatMap(([Size, look], row) =>
        tones.map((Tone, column) =>
          variant(
            { Size, Tone },
            {
              ...look,
              x: column * 160,
              y: row * 80,
              holds: [textLayer(`${Size} ${Tone}`, place(0, 0, 90, 20))]
            }
          )
        )
      )
    }
  ])
  await desk.publishAs('e2e-design-system', 'E2E design system')
  await saveAs(editor, 'design-system.fig')

  await desk.startDocument()
  await desk.openManager()
  await desk.enable('E2E design system')
  await desk.row('E2E design system').getByRole('button', { name: 'Prefer this library' }).click()
  await desk.closeManager()
  await page.getByRole('button', { name: 'List view' }).click()
  await desk.insert(desk.assets('Button'))
  const variants = propertySection(page, 'Variants')
  for (const [property, value] of [
    ['Size', 'Large'],
    ['Tone', 'Brand']
  ]) {
    await variants.getByRole('combobox', { name: property }).click()
    await page.getByRole('option', { name: value }).click()
    await expect(variants.getByRole('combobox', { name: property })).toHaveText(value)
  }

  // From here on, nothing about libraries can be fetched.
  await page.route(/library/, (route) =>
    route.request().resourceType() === 'fetch' ? route.abort() : route.fallback()
  )
  await saveAndReopen(editor, 'consumer.fig')

  const [instance] = await editor.layers()
  expect(instance).toMatchObject({ type: 'INSTANCE', ...sizes.Large })
  const [label] = instance.childIds
  expect((await editor.layer(label)).text).toBe('Large Brand')
  expect((await editor.layer(instance.componentId ?? '')).componentPropertyValues).toEqual({
    Size: 'Large',
    Tone: 'Brand'
  })
  expect(await desk.sourceOf(instance)).toBe('e2e-design-system')
  await expect(page.getByText(/send was called before connect/i)).toHaveCount(0)
  editor.expectNoCrash()
})
