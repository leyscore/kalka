import type { Download, Locator, Page } from '@playwright/test'

import type { ExportSetting, SceneNode } from '@kalka/scene-graph'

import type { CanvasHelper } from './canvas'
import { editorStore } from './editor/store'
import { propertyItems, propertySection } from './properties'

/** The Export section of the Design panel, driven as a person uses it. */
export class ExportPanel {
  readonly section: Locator
  /** One for each export set on the selection. */
  readonly rows: Locator
  /** Exports what the rows say. */
  readonly button: Locator
  readonly previewToggle: Locator
  private readonly page: Page

  constructor(private readonly canvas: CanvasHelper) {
    this.page = canvas.page
    this.section = propertySection(this.page, 'Export')
    this.rows = propertyItems(this.page, 'exportSettings')
    this.button = this.page.getByTestId('export-button')
    this.previewToggle = this.page.getByTestId('export-preview-toggle')
  }

  async add() {
    await this.section.getByRole('button', { name: 'Add export' }).click()
    await this.canvas.waitForRender()
  }

  async remove(row = 0) {
    await this.rows.nth(row).hover()
    await this.rows.nth(row).getByRole('button', { name: 'Remove export' }).click()
    await this.canvas.waitForRender()
  }

  format(row = 0): Locator {
    return this.rows.nth(row).getByRole('combobox', { name: 'Export format' })
  }

  scale(row = 0): Locator {
    return this.rows.nth(row).getByRole('textbox', { name: 'Export scale' })
  }

  /** A format in the open menu. */
  option(name: string | RegExp): Locator {
    return this.page.getByRole('option', { name })
  }

  async chooseFormat(name: string, row = 0) {
    await this.format(row).click()
    await this.option(name).click()
    await this.canvas.waitForRender()
  }

  /**
   * Exports as a browser download. Where the browser has a save dialog the app asks it first, and
   * one opened without a screen never answers, so the page goes without.
   */
  async download(): Promise<Download> {
    await this.page.evaluate(() => {
      window.showSaveFilePicker = undefined
    })
    const downloading = this.page.waitForEvent('download')
    await this.button.click()
    return downloading
  }

  /** What each selected layer is set to export. */
  async settings(): Promise<ExportSetting[][]> {
    const store = await editorStore(this.page)
    return store.evaluate(({ graph, state }) =>
      Array.from(state.selectedIds, (id) => graph.getNode(id)?.exportSettings ?? [])
    )
  }
}

/** Leaves only these layers on the page, filled squares in a row, and selects them. */
export async function selectOnly(canvas: CanvasHelper, layers: Array<Partial<SceneNode>>) {
  const store = await editorStore(canvas.page)
  await store.evaluate((document, wanted) => {
    const { graph, state } = document
    for (const { id } of graph.getChildren(state.currentPageId)) graph.deleteNode(id)
    const ids = wanted.map((changes, index) => {
      // A shape has a fill as if drawn; without one a layer has nothing to export.
      const id = document.createShape('RECTANGLE', 100 + index * 140, 100, 100, 100)
      graph.updateNode(id, changes)
      return id
    })
    document.select(ids)
    document.requestRender()
  }, layers)
  await canvas.waitForRender()
}
