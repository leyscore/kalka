import { expect, type Locator } from '@playwright/test'

import type { VariableType, VariableValue } from '@kalka/scene-graph'

import { variablesAddTestId } from '#tests/helpers/test-ids'

import type { EditorSession } from './session'

/** A variable to put in the document before a story starts. */
export interface VariablePlan {
  name: string
  type: VariableType
  value: VariableValue
}

/** The Variables page: the list, and the inspector of what is selected in it. */
export class VariablesDesk {
  constructor(private readonly editor: EditorSession) {}

  private part(testId: string): Locator {
    return this.editor.page.getByTestId(testId)
  }

  get dialog(): Locator {
    return this.part('variables-page')
  }

  get search(): Locator {
    return this.part('variables-search-input')
  }

  /** The field a name of the list is typed in, in place. */
  get cell(): Locator {
    return this.part('variables-cell-input')
  }

  /** What the inspector shows for one variable, and for several. */
  get inspector(): Locator {
    return this.part('token-inspector')
  }

  get severalInspector(): Locator {
    return this.part('token-bulk-inspector')
  }

  /** The settings of a mode, once `openMode` or `addMode` opened them. */
  get mode(): Locator {
    return this.part('variables-mode')
  }

  /** The variable's name in the inspector. */
  get name(): Locator {
    return this.inspector.getByRole('textbox', { name: 'Name', exact: true })
  }

  /** The CSS the document gives its variables. */
  get stylesheet(): Locator {
    return this.part('token-output')
  }

  /** The rows listed, or the one that says this. */
  rows(saying?: string): Locator {
    const all = this.part('variable-row')
    return saying ? all.filter({ hasText: saying }) : all
  }

  /** Puts a collection with these variables in the document, and opens the page on it. */
  async openWith(collection: string, plans: VariablePlan[]): Promise<void> {
    await this.editor.page.evaluate(
      ([title, all]) => {
        const store = window.kalka?.getStore?.()
        if (!store) throw new Error('No open document')
        const { id } = store.graph.createCollection(title)
        for (const { name, type, value } of all) store.graph.createVariable(name, type, id, value)
        store.requestRender()
      },
      [collection, plans] as const
    )
    await this.open()
    await expect(this.rows()).toHaveCount(plans.length)
    // The page keeps showing the code from one opening to the next.
    if (await this.stylesheet.isVisible()) await this.part('variables-show-code').click()
  }

  /** Opens the page from the design panel. */
  async open(): Promise<void> {
    const section = this.editor.page.getByRole('region', { name: 'Variables' })
    await section.getByRole('button', { name: 'Open variables' }).click()
    await expect(this.dialog).toBeVisible()
  }

  /** Shows the CSS names in the list, and the stylesheet under it. */
  async showCode(): Promise<void> {
    if (await this.stylesheet.isHidden()) await this.part('variables-show-code').click()
    await expect(this.stylesheet).toBeVisible()
  }

  /** The top of a mode's column in the list. */
  column(mode: string): Locator {
    return this.part('variables-mode-column').filter({ hasText: mode })
  }

  async openMode(name: string): Promise<void> {
    await this.column(name).click()
    await expect(this.mode).toBeVisible()
  }

  /** Adds a mode, whose settings then open on their own. */
  async addMode(): Promise<void> {
    await this.part('variables-add-mode').click()
    await expect(this.mode).toBeVisible()
  }

  /** Picks a kind in the menu of Create variable. The new name then opens for typing. */
  async add(type: VariableType): Promise<void> {
    await this.part('variables-add-variable').click()
    await this.part(variablesAddTestId(type)).click()
    await expect(this.cell).toBeFocused()
  }

  /** Selects a variable, and waits until the inspector is about it. */
  async pick(name: string): Promise<void> {
    await this.rows(name).click()
    await expect(this.name).toHaveValue(name)
  }

  async rename(from: string, to: string): Promise<void> {
    await this.pick(from)
    await this.name.fill(to)
    await this.name.press('Enter')
    await expect(this.rows(to)).toHaveCount(1)
  }
}
