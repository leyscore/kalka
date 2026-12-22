import type { Locator, Page } from '@playwright/test'

import type { SceneNode } from '@kalka/scene-graph'

import { expect } from '#tests/e2e/fixtures'

import { editorStore } from './editor-store'

export type SourceName = 'Design JSX' | 'Tailwind JSX' | 'HTML/CSS'

/** The Code tab, driven as a person uses it. */
export class CodePanel {
  readonly root: Locator
  readonly editor: Locator
  /** The text being edited. */
  readonly content: Locator
  readonly status: Locator
  /** The tag names marked for the element the cursor is in. */
  readonly activeTags: Locator

  constructor(private readonly page: Page) {
    this.root = page.getByTestId('code-panel-root')
    this.editor = page.locator('[data-slot="code-editor"]')
    this.content = this.editor.locator('.cm-content')
    this.status = page.getByTestId('code-panel-status')
    this.activeTags = this.editor.locator('.cm-layer-tag')
  }

  /** Shows the selection in a language; the app itself starts on HTML and CSS. */
  async open(source: SourceName = 'Design JSX') {
    await this.page.getByTestId('properties-tab-code').click()
    await this.show(source)
  }

  async show(source: SourceName) {
    await this.page.getByTestId('code-panel-source').click()
    await this.page.getByRole('option', { name: source }).click()
  }

  /** Opens Design JSX to write new layers in, with nothing selected. */
  async compose() {
    await this.open()
    await this.root.getByRole('button', { name: 'Write JSX' }).click()
    await expect(this.content).toBeVisible()
  }

  /** The line that writes a layer's opening tag. */
  tagLine(layerName: string): Locator {
    return this.editor.locator('.cm-line', { hasText: `name="${layerName}"` })
  }

  /** Code underlined for a problem. */
  underlined(severity: 'info' | 'warning'): Locator {
    return this.editor.locator(`.cm-lintRange-${severity}`)
  }

  async putCursorIn(layerName: string) {
    await this.tagLine(layerName).click({ position: { x: 24, y: 8 } })
  }

  /** Types over one word on a layer's line. */
  async retype(layerName: string, word: string, text: string) {
    const token = this.tagLine(layerName).locator('span', { hasText: new RegExp(`^${word}$`) })
    await token.dblclick()
    await this.page.keyboard.type(text)
  }

  text(): Promise<string> {
    return this.content.innerText()
  }

  /** Pastes over all of the code, which leaves its layers to be linked again. */
  async pasteOver(code: string) {
    await this.content.focus()
    await this.page.keyboard.press('ControlOrMeta+a')
    await this.page.keyboard.insertText(code)
  }

  /** Clicking anywhere else in the app takes focus from the code, as this does. */
  async leave() {
    await this.page.getByTestId('code-panel-copy').focus()
  }

  async reset() {
    await this.page.getByTestId('code-panel-reset').click()
  }
}

/** The first layer with a name, or `null` when the document has none. */
export async function layerNamed(page: Page, name: string) {
  const store = await editorStore(page)
  return store.evaluate(({ graph }, wanted) => {
    for (const { id, name: found, width, height } of graph.getAllNodes())
      if (found === wanted) return { id, width, height }
    return null
  }, name)
}

/** Changes a layer as the Design panel commits an edit: one undo step. */
export async function editLayer(page: Page, name: string, changes: Partial<SceneNode>) {
  const layer = await layerNamed(page, name)
  if (!layer) throw new Error(`No layer is named ${name}`)
  const store = await editorStore(page)
  await store.evaluate(
    (document, edit) => document.updateNodeWithUndo(edit.id, edit.changes, 'Edit'),
    { id: layer.id, changes }
  )
}
