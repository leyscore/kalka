import { expect, test, type Page } from '@playwright/test'

import { EditorSession } from '#tests/helpers/editor/session'

// Each story reloads the app, so it opens a browser context and storage of its own.

const recoveryDialog = (page: Page) =>
  page.getByRole('alertdialog', { name: 'Recover unsaved work' })

/** Draws a rectangle in a new document and gives it a name to find it by later. */
async function drawNamed(page: Page, name: string) {
  const editor = new EditorSession(page)
  await page.goto('/')
  await editor.canvas.waitForInit()
  const { id } = await editor.draw('r', 320, 220, 240, 140)
  await editor.press('Mod+r')
  await expect(page.getByTestId('layers-item-input')).toBeFocused()
  await editor.press('Mod+a')
  await page.keyboard.type(name)
  await editor.press('Enter')
  await expect.poll(async () => (await editor.layer(id)).name).toBe(name)
  return editor
}

/** Writes the recovery copy now instead of after its pause. */
async function keepRecoveryCopy(page: Page) {
  await page.evaluate(() => window.kalka?.getStore?.()?.persistRecoveryNow())
}

/** Reloads and leaves the page although the browser warns of unsaved work. */
async function reloadAnyway(page: Page) {
  page.once('dialog', (dialog) => void dialog.accept())
  await page.reload()
}

function recoveryCopies(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open('kalka-recovery')
        opening.onerror = () => reject(opening.error)
        opening.onsuccess = () => {
          const counting = opening.result.transaction('meta').objectStore('meta').count()
          counting.onerror = () => reject(counting.error)
          counting.onsuccess = () => {
            opening.result.close()
            resolve(counting.result)
          }
        }
      })
  )
}

test('a draft closes without asking and recovery keeps it', async ({ page }) => {
  test.setTimeout(45_000)
  const editor = await drawNamed(page, 'Retained recovery rectangle')
  await keepRecoveryCopy(page)

  await editor.press('Mod+t')
  const home = page.getByTestId('recent-files-home')
  await expect(home).toBeVisible()
  await expect(page.getByTestId('tabbar-tab')).toHaveCount(1)

  // As in Figma, closing a draft's tab asks nothing: the draft stays on Home.
  await page.getByTestId('tabbar-close').first().click()
  await expect(page.getByTestId('tabbar-tab')).toHaveCount(0)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(home.getByTestId('home-draft')).toHaveCount(1)
  await expect.poll(() => recoveryCopies(page)).toBe(1)

  await reloadAnyway(page)
  await recoveryDialog(page).getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText('Retained recovery rectangle')).toBeVisible()
})

test('a document discarded from the recovery dialog can be put back', async ({ page }) => {
  test.setTimeout(45_000)
  await drawNamed(page, 'Thrown away by mistake')
  await keepRecoveryCopy(page)
  await reloadAnyway(page)

  // Discard leaves an Undo in the dialog instead of losing the document on one click.
  const dialog = recoveryDialog(page)
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await expect(dialog.getByRole('button', { name: 'Restore' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Undo' }).click()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()

  await reloadAnyway(page)
  await dialog.getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText('Thrown away by mistake')).toBeVisible()
})

test('a reload a moment after an edit still offers it back', async ({ page }) => {
  test.setTimeout(45_000)
  await drawNamed(page, 'Rectangle drawn just before a reload')
  // Nothing asks for the copy: it has to be there a moment after the last edit.
  await page.waitForTimeout(1_500)
  await reloadAnyway(page)
  await recoveryDialog(page).getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText('Rectangle drawn just before a reload')).toBeVisible()
})
