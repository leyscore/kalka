import { expect, type Locator, type Page } from '@playwright/test'

import { boxOf, type EditorSession } from './session'

/** Where over a row a dragged one is let go: on an edge, or in the middle to go inside. */
const LANDINGS = { above: 2, inside: 12, below: 26 }

/** The list of layers beside the canvas, front one first. */
export class LayersPanel {
  readonly rows: Locator
  /** The field a name is typed in, in place of its row. */
  readonly nameField: Locator
  readonly #page: Page

  constructor({ page }: Pick<EditorSession, 'page'>) {
    this.#page = page
    this.rows = page.getByTestId('layers-item')
    this.nameField = page.getByTestId('layers-item-input')
  }

  /** The row of a layer, by the whole of its name. */
  named(name: string): Locator {
    return this.rows.filter({ has: this.#page.getByText(name, { exact: true }) })
  }

  get chosen(): Locator {
    return this.rows.and(this.#page.locator('[data-selected]'))
  }

  /** Double-clicks a layer, which opens its name for typing. */
  async startRenaming(name: string): Promise<void> {
    await this.named(name).dblclick()
    await expect(this.nameField).toBeFocused()
  }

  /** Drags a layer over another and stays there, button down, while `look` runs. */
  async carry(
    name: string,
    where: keyof typeof LANDINGS,
    other: string,
    look: (over: Locator) => Promise<void> = async () => undefined
  ): Promise<void> {
    const { mouse } = this.#page
    const over = this.named(other)
    const [from, to] = [await boxOf(this.named(name)), await boxOf(over)]
    const across = 80
    await mouse.move(from.x + across, from.y + from.height / 2)
    await mouse.down()
    await mouse.move(to.x + across, to.y + LANDINGS[where], { steps: 20 })
    await look(over)
    await mouse.up()
  }
}
