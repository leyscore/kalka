import { expect, type Locator, type Page } from '@playwright/test'

import type { EditorSession, Point } from './session'

/** The Lint tab, and the markers the same check puts on the canvas. */
export class DesignCheck {
  constructor(private readonly editor: EditorSession) {}

  get page(): Page {
    return this.editor.page
  }

  get tab(): Locator {
    return this.page.getByRole('tab', { name: /^Lint/ })
  }

  get panel(): Locator {
    return this.page.getByRole('region', { name: 'Lint' })
  }

  /** What a marker says when it is pointed at. */
  get tooltip(): Locator {
    return this.page.getByTestId('issue-marker-tooltip')
  }

  /** Opens Lint, and waits for the check that follows the last edit. */
  async open(): Promise<void> {
    await this.tab.click()
    await expect(this.panel.getByText('Low text contrast')).toBeVisible()
  }

  /** The issue of one layer: its row, and the fixes beside it. */
  issue(layer: string): { row: Locator; item: Locator } {
    const row = this.panel.locator(`[data-node-id="${layer}"]`)
    const item = this.panel
      .getByRole('listitem')
      .filter({ has: this.page.locator(`[data-node-id="${layer}"]`) })
    return { row, item }
  }

  /** Applies the fix a row offers once it is pointed at. */
  async fix(layer: string, name: string): Promise<void> {
    const { item } = this.issue(layer)
    await item.hover()
    await item.getByRole('button', { name }).click()
  }

  /** The layer outlined on the canvas for the issue pointed at. */
  outlined(): Promise<string | null> {
    return this.page.evaluate(
      () => window.kalka?.getStore?.().state.designIssues?.highlight?.nodeId ?? null
    )
  }

  /** How many markers are on the canvas. */
  markers(): Promise<number> {
    return this.page.evaluate(
      () => window.kalka?.getStore?.().state.designIssues?.markers.length ?? 0
    )
  }

  /**
   * Rests the pointer on a marker. A marker is drawn a frame after the check finds the issue, so
   * the pointer keeps trembling there, as a hand does, until the marker answers.
   */
  async pointAt(marker: Point): Promise<void> {
    await expect.poll(() => this.markers()).toBeGreaterThan(0)
    let tremble = 0
    await expect(async () => {
      tremble = 1 - tremble
      await this.editor.canvas.hover(marker.x + tremble, marker.y)
      await expect(this.tooltip).toBeVisible({ timeout: 250 })
    }).toPass()
  }
}
