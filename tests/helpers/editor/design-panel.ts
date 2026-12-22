import { expect, type Locator, type Page } from '@playwright/test'

import { propertyField, propertyItems, propertySection } from '#tests/helpers/properties'

import { boxOf, type EditorSession } from './session'

/** The lists of the panel that hold one row per paint or effect. */
export type RowList = 'fills' | 'strokes' | 'effects'

const SECTION: Record<RowList, string> = { fills: 'Fill', strokes: 'Stroke', effects: 'Effects' }
const ITEM: Record<RowList, string> = { fills: 'fill', strokes: 'stroke', effects: 'effect' }

/** The Design panel beside the canvas, for what is selected there. */
export class DesignPanel {
  constructor(private readonly editor: EditorSession) {}

  get page(): Page {
    return this.editor.page
  }

  /** The panel of one selected layer, of several, or of the page when nothing is selected. */
  about(what: 'single' | 'multi' | 'empty'): Locator {
    return this.page.getByTestId(`design-panel-${what}`)
  }

  section(name: string): Locator {
    return propertySection(this.page, name)
  }

  field(property: string): Locator {
    return propertyField(this.page, property)
  }

  /** A number of the panel, by the name it has for a screen reader. */
  number(name: string): Locator {
    return this.page.getByRole('spinbutton', { name, exact: true })
  }

  /** Waits until numbers of the panel read this, by name. */
  async expectNumbers(values: Record<string, number>): Promise<void> {
    for (const [name, value] of Object.entries(values)) {
      await expect(this.number(name)).toHaveAttribute('aria-valuenow', String(value))
    }
  }

  /** Types over a number and confirms it, or leaves it unfinished. */
  async typeNumber(name: string, value: string, confirm = true): Promise<void> {
    await this.number(name).dblclick()
    await this.editor.press('Mod+a')
    await this.page.keyboard.type(value)
    if (confirm) await this.editor.press('Enter')
  }

  /** Presses the mouse on a number and drags it sideways, without letting go. */
  async holdScrub(name: string, distance: number): Promise<void> {
    const { x, y, width, height } = await boxOf(this.number(name))
    const from = { x: x + width / 2, y: y + height / 2 }
    await this.page.mouse.move(from.x, from.y)
    await this.page.mouse.down()
    await this.page.mouse.move(from.x + distance, from.y, { steps: 4 })
  }

  rows(list: RowList): Locator {
    return propertyItems(this.page, list)
  }

  /** Adds a row with the section's plus, and returns that list's first row. */
  async add(list: RowList): Promise<Locator> {
    const before = await this.rows(list).count()
    await this.section(SECTION[list])
      .getByRole('button', { name: `Add ${ITEM[list]}` })
      .click()
    await expect(this.rows(list)).toHaveCount(before + 1)
    return this.rows(list).first()
  }

  remove(list: RowList): Locator {
    return this.rows(list)
      .first()
      .getByRole('button', { name: `Remove ${ITEM[list]}` })
  }

  /** The eye of a list's first row, pressed while the row shows. */
  eye(list: RowList): Locator {
    return this.rows(list).first().getByRole('button', { name: 'Toggle visibility' })
  }

  /** The hex value of a list's first row. */
  hex(list: 'fills' | 'strokes'): Locator {
    return this.rows(list).first().locator('[data-property="color-hex"]')
  }

  async choose(select: Locator, option: string): Promise<void> {
    await select.click()
    await this.page.getByRole('option', { name: option, exact: true }).click()
  }

  get blendMode(): Locator {
    return this.section('Appearance').getByRole('combobox', { name: 'Blend mode' })
  }
}
