import { expect, type Locator } from '@playwright/test'

import type { EditorSession, LayerPlan } from './session'

/** The text layer whose letters take the keyboard, or null when no text is being edited. */
export interface OpenText {
  id: string
  text: string
}

/** A black text layer at a point of the page, as a paste or an agent would leave it. */
export function textLayer(text: string, fields: Partial<LayerPlan> = {}): LayerPlan {
  return { type: 'TEXT', name: text, text, x: 200, y: 200, width: 150, height: 30, ...fields }
}

/** Writing in an open editor: opening a text, typing, and the Typography section beside it. */
export class TextDesk {
  constructor(private readonly editor: EditorSession) {}

  get typography(): Locator {
    return this.editor.page.getByRole('region', { name: 'Typography' })
  }

  /** The less used text settings, behind the button beside the alignments; opens them if needed. */
  async details(): Promise<Locator> {
    const details = this.editor.page.getByRole('dialog', { name: 'More text settings' })
    if (!(await details.isVisible()))
      await this.typography.getByRole('button', { name: 'More text settings' }).click()
    await expect(details).toBeVisible()
    return details
  }

  openText(): Promise<OpenText | null> {
    return this.editor.page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const id = store?.state.editingTextId
      return id ? { id, text: store.graph.getNode(id)?.text ?? '' } : null
    })
  }

  /** Waits until the letters typed next go to this layer. */
  async expectOpen(id: string): Promise<void> {
    await expect.poll(async () => (await this.openText())?.id).toBe(id)
    await this.editor.canvas.waitForTextEditor()
  }

  async expectClosed(): Promise<void> {
    await expect.poll(() => this.openText()).toBeNull()
  }

  /** Opens a text whose layer is on the current page, every letter selected. */
  async open(id: string): Promise<void> {
    await this.editor.select(id)
    await this.editor.press('Enter')
    await this.expectOpen(id)
  }

  /** Types a value in a number field, of the Typography section unless told, and confirms it. */
  async setNumber(field: string, value: string, section = this.typography): Promise<void> {
    await section.getByRole('spinbutton', { name: field }).click()
    await this.editor.press('Mod+a')
    await this.editor.page.keyboard.type(value)
    await this.editor.press('Enter')
  }

  async choose(list: string, option: string, section = this.typography): Promise<void> {
    await section.getByRole('combobox', { name: list }).click()
    await this.editor.page.getByRole('option', { name: option }).click()
  }
}
