import { expect, type Locator } from '@playwright/test'
import * as v from 'valibot'

import type { SceneNode } from '@kalka/scene-graph'

import type { EditorSession } from './session'

const Publication = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ revisionId: v.pipe(v.string(), v.nonEmpty()) })
)

/** The Assets panel and the dialogs behind it: finding, publishing and enabling libraries. */
export class LibraryDesk {
  constructor(private readonly editor: EditorSession) {}

  private get page() {
    return this.editor.page
  }

  get panel(): Locator {
    return this.page.getByTestId('assets-panel')
  }

  get manager(): Locator {
    return this.page.getByTestId('asset-libraries-dialog')
  }

  get publishDialog(): Locator {
    return this.page.getByRole('dialog').filter({ hasText: 'Publish library' })
  }

  /** The assets listed, or the one whose row says this. */
  assets(saying?: string): Locator {
    const all = this.page.getByTestId('asset-item')
    return saying ? all.filter({ hasText: saying }) : all
  }

  async showAssets({ asList = false } = {}): Promise<void> {
    await this.page.getByTestId('left-panel-assets-tab').click()
    if (asList) await this.page.getByRole('button', { name: 'List view' }).click()
  }

  /** Inserts an asset with the button of its row, which selects the new instance. */
  async insert(asset: Locator): Promise<void> {
    const before = await this.editor.selection()
    await asset.getByTestId('asset-insert').click()
    await expect.poll(() => this.editor.selection()).not.toEqual(before)
    await this.editor.canvas.waitForRender()
  }

  async openManager(): Promise<void> {
    await this.showAssets()
    await this.page.getByRole('button', { name: 'Manage libraries' }).click()
    await expect(this.manager).toBeVisible()
  }

  async closeManager(): Promise<void> {
    await this.page.keyboard.press('Escape')
    await expect(this.manager).toBeHidden()
  }

  async openPublish(): Promise<void> {
    await this.openManager()
    await this.page.getByRole('button', { name: 'Publish library' }).click()
    await expect(this.publishDialog).toBeVisible()
  }

  /** Confirms the open publish dialog, and waits until the library is out. */
  async confirmPublish(): Promise<void> {
    await this.publishDialog.getByRole('button', { name: 'Publish library' }).click()
    await expect(this.publishDialog.getByLabel('Library ID')).toBeHidden()
  }

  /** Publishes the document for the first time, under this identity. */
  async publishAs(id: string, name: string): Promise<void> {
    await this.openPublish()
    await this.publishDialog.getByLabel('Library ID').fill(id)
    await this.publishDialog.getByLabel('Library name').fill(name)
    await this.confirmPublish()
    await this.closeManager()
  }

  /** The row of a library in the manager. */
  row(name: string): Locator {
    return this.manager.getByText(name).locator('..').locator('..')
  }

  /** Turns a library on for the document, from the open manager. */
  async enable(name: string): Promise<void> {
    await this.row(name).getByRole('button', { name: 'Enable library' }).click()
  }

  /** The library an instance's component comes from. A variant's is that of the set around it. */
  async sourceOf(instance: SceneNode): Promise<string | undefined> {
    const main = await this.editor.layer(instance.componentId ?? '')
    const around = await this.editor.layer(main.parentId ?? '')
    return (main.librarySource ?? around.librarySource)?.identity.libraryId
  }

  /** The revision the document says it was last published as. */
  async publishedRevision(): Promise<string> {
    const note = await this.page.evaluate(() => {
      const graph = window.kalka?.getStore?.()?.graph
      const root = graph?.getNode(graph.rootId)
      return root?.pluginData.find(({ key }) => key === 'sourceLibraryPublication')?.value
    })
    return v.parse(Publication, note).revisionId
  }

  /** Opens a new document in a new tab. */
  async startDocument(): Promise<void> {
    await this.editor.press('Mod+n')
    await this.page.getByTestId('home-new-document').click()
    await expect.poll(() => this.editor.pages().catch(() => [])).toHaveLength(1)
    await expect.poll(() => this.editor.layers()).toEqual([])
  }
}
