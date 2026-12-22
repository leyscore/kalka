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

  /** What the inspector shows for one variable, for several, and for the collection. */
  get inspector(): Locator {
    return this.part('token-inspector')
  }

  get severalInspector(): Locator {
    return this.part('token-bulk-inspector')
  }

  get collection(): Locator {
    return this.part('collection-inspector')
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
  }

  /** Opens the page from the design panel. */
  async open(): Promise<void> {
    const section = this.editor.page.getByRole('region', { name: 'Variables' })
    await section.getByRole('button', { name: 'Open variables' }).click()
    await expect(this.dialog).toBeVisible()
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
