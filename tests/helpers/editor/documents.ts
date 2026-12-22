import { basename } from 'node:path'

import { expect, type Locator, type Page } from '@playwright/test'

import { boxOf } from '#tests/helpers/editor/session'
import { testPath } from '#tests/helpers/paths'

/** Where a file let go over the canvas lands, from its corner. */
const LANDING = 200

/** A file on disk, or one written for the test. */
type DroppedFile = string | { name: string; text: string }

/** The documents open in the window: Home, and one tab for each document beside it. */
export class OpenDocuments {
  readonly home: Locator
  readonly all: Locator

  constructor(readonly page: Page) {
    this.home = page.getByTestId('recent-files-home')
    this.all = page.getByTestId('tabbar-tab')
  }

  /** The document in front. */
  get front(): Locator {
    return this.all.and(this.page.getByRole('tab', { selected: true }))
  }

  /** The question asked before unsaved work is lost. */
  get question(): Locator {
    return this.page.getByRole('alertdialog', { name: /has unsaved changes/ })
  }

  named(name: string): Locator {
    return this.all.filter({ hasText: name })
  }

  /** The dot of a tab whose document has work that no file holds. */
  unsaved(tab = this.front): Locator {
    return tab.getByRole('img', { name: 'Unsaved changes' })
  }

  async goHome(): Promise<void> {
    await this.page.getByTestId('tabbar-dashboard').click()
    await expect(this.home).toBeVisible()
  }

  /** Starts blank documents with the plus after the tabs. */
  async startNew(count = 1): Promise<void> {
    const before = await this.all.count()
    for (let started = 0; started < count; started++) await this.plus.click()
    await expect(this.all).toHaveCount(before + count)
  }

  get plus(): Locator {
    return this.page.getByTestId('tabbar-new')
  }

  /** Presses the cross of a tab, which shows under the pointer. */
  async close(tab = this.front): Promise<void> {
    await tab.hover()
    await tab
      .locator('..')
      .getByRole('button', { name: /^Close / })
      .click()
  }

  /** Answers the question asked before unsaved work is lost. */
  async answer(choice: 'Save' | 'Don’t Save' | 'Cancel'): Promise<void> {
    await this.question.getByRole('button', { name: choice, exact: true }).click()
    await expect(this.question).toBeHidden()
  }

  /** Lets a file go over the canvas, as a drag from the desktop does. */
  async drop(file: DroppedFile): Promise<void> {
    const picker = await this.page.evaluateHandle(() => {
      const input = document.createElement('input')
      input.type = 'file'
      return input
    })
    await picker.setInputFiles(
      typeof file === 'string'
        ? file
        : { name: file.name, mimeType: '', buffer: Buffer.from(file.text) }
    )
    const canvas = this.page.getByTestId('canvas-element')
    const { x, y } = await boxOf(canvas)
    await canvas.evaluate(
      (target, [{ files }, clientX, clientY]) => {
        const dataTransfer = new DataTransfer()
        for (const each of files ?? []) dataTransfer.items.add(each)
        const drag = { bubbles: true, cancelable: true, clientX, clientY, dataTransfer }
        for (const moment of ['dragover', 'drop']) target.dispatchEvent(new DragEvent(moment, drag))
      },
      [picker, x + LANDING, y + LANDING] as const
    )
    await picker.dispose()
  }

  /** Opens a design of `tests/fixtures` by dropping it on the canvas, until it is ready. */
  async openFixture(file: string): Promise<Locator> {
    await this.drop(testPath('fixtures', file))
    const tab = this.named(basename(file, '.fig')).last()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    await this.untilReady()
    return tab
  }

  /** Waits until the document in front has the layers of its open page. */
  async untilReady(): Promise<void> {
    // A large file takes a busy machine longer than an expectation waits by itself.
    await this.page.waitForFunction(() => {
      const store = window.kalka?.getStore?.()
      if (!store || store.state.preparation) return false
      return store.graph.getChildren(store.state.currentPageId).length > 0
    })
  }
}
