import { expect, test, type JSHandle, type Locator, type Page } from '@playwright/test'

import type { Effect, Fill, NodeType, SceneNode, Stroke } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'

import { CanvasHelper } from '#tests/helpers/canvas'
import { propertySection } from '#tests/helpers/properties'

/** A layer to put in the document, with the ones inside it. */
export interface Sketch extends Partial<Omit<SceneNode, 'type'>> {
  type: NodeType
  children?: Sketch[]
}

/** An opaque paint: its red, green and blue from 0 to 1, then the alpha of its color. */
export function solid(r: number, g: number, b: number, a = 1): Fill {
  return { type: 'SOLID', color: { r, g, b, a }, visible: true, opacity: 1 }
}

/** A black drop shadow at a quarter strength, 4 px down, unless told otherwise. */
export function shadow(look: Partial<Effect> = {}): Effect {
  return {
    type: 'DROP_SHADOW',
    color: { r: 0, g: 0, b: 0, a: 0.25 },
    offset: { x: 0, y: 4 },
    radius: 12,
    spread: 0,
    visible: true,
    ...look
  }
}

export function outline(look: Partial<Stroke> = {}): Stroke {
  return {
    color: { r: 0, g: 0, b: 0, a: 1 },
    weight: 1,
    opacity: 1,
    visible: true,
    align: 'CENTER',
    type: 'SOLID',
    ...look
  }
}

/** Drives the properties panel of an open editor, and reads what it wrote to the document. */
export class PanelBench {
  readonly canvas: CanvasHelper

  constructor(readonly page: Page) {
    this.canvas = new CanvasHelper(page)
  }

  async open(url = '/?test') {
    await this.page.goto(url)
    await this.canvas.waitForInit()
    return this
  }

  /** Runs in the page, with the editor's store and one serializable value. */
  async ask<Given, Answer>(
    run: (given: { editor: EditorStore; with: Given }) => Answer | Promise<Answer>,
    given: Given
  ): Promise<Answer> {
    const inputs: JSHandle = await this.page.evaluateHandle((value) => {
      const editor = window.kalka?.getStore?.()
      if (!editor) throw new Error('The editor is not open')
      return { editor, with: value }
    }, given)
    try {
      return await inputs.evaluate(run)
    } finally {
      await inputs.dispose()
    }
  }

  /** Adds layers to the page, last on top, and returns the outer ones' ids. Selects none. */
  async sketch(...layers: Sketch[]): Promise<string[]> {
    const ids = await this.ask(({ editor, with: sketches }) => {
      const add = (parentId: string, { children = [], type, ...look }: Sketch): string => {
        const { id } = editor.graph.createNode(type, parentId, look)
        for (const child of children) add(id, child)
        return id
      }
      const added = sketches.map((sketch) => add(editor.state.currentPageId, sketch))
      editor.clearSelection()
      editor.requestRender()
      return added
    }, layers)
    await this.canvas.waitForRender()
    return ids
  }

  /** Adds one layer to the page and selects it. */
  async inspect(layer: Sketch): Promise<string> {
    const [id] = await this.sketch(layer)
    await this.select(id)
    return id
  }

  /** Adds a layer as its tool makes it, with that tool's own looks, and selects it. */
  async shape(
    type: 'FRAME' | 'LINE' | 'RECTANGLE' | 'TEXT',
    [x, y, width, height]: [number, number, number, number],
    look: Partial<SceneNode> = {}
  ): Promise<string> {
    const id = await this.ask(
      ({ editor, with: made }) => {
        const layer = editor.createShape(made.type, made.x, made.y, made.width, made.height)
        editor.updateNode(layer, made.look)
        return layer
      },
      { type, x, y, width, height, look }
    )
    await this.select(id)
    return id
  }

  async select(...ids: string[]) {
    await this.ask(({ editor, with: chosen }) => editor.select(chosen), ids)
    await this.canvas.waitForRender()
  }

  /** Writes to a layer without going through the panel. */
  async set(id: string, look: Partial<SceneNode>) {
    await this.ask(({ editor, with: change }) => editor.updateNode(change.id, change.look), {
      id,
      look
    })
  }

  read<Key extends keyof SceneNode>(id: string, ...keys: Key[]): Promise<Pick<SceneNode, Key>> {
    return this.readAll([id], ...keys).then(([layer]) => layer)
  }

  readAll<Key extends keyof SceneNode>(
    ids: string[] | 'selection',
    ...keys: Key[]
  ): Promise<Pick<SceneNode, Key>[]> {
    return this.ask(
      ({ editor, with: { ids, keys } }) =>
        (ids === 'selection' ? [...editor.state.selectedIds] : ids).map((id) => {
          const layer = editor.graph.getNode(id)
          if (!layer) throw new Error(`No layer ${id}`)
          return Object.fromEntries(keys.map((key) => [key, layer[key]])) as Pick<SceneNode, Key>
        }),
      { ids, keys }
    )
  }

  /** One property of each selected layer, in the order they were selected. */
  async selection<Key extends keyof SceneNode>(key: Key): Promise<SceneNode[Key][]> {
    return (await this.readAll('selection', key)).map((layer) => layer[key])
  }

  /** What undo would take back. */
  lastEdit() {
    return this.ask(({ editor }) => editor.undo.undoLabel, null)
  }

  /** The name of the variable the selected layer's property follows, if any. */
  boundName(path: string): Promise<string | null> {
    return this.ask(({ editor, with: property }) => {
      const [id] = editor.state.selectedIds
      const variable = editor.getNode(id)?.boundVariables[property]
      return variable ? (editor.getVariable(variable)?.name ?? null) : null
    }, path)
  }

  /** Undoes once the panel no longer has the keyboard, by way of a section's heading. */
  async undoAfter(section: string) {
    const heading = propertySection(this.page, section).getByRole('heading', { name: section })
    await heading.first().click()
    await this.canvas.undo()
  }

  async choose(select: Locator, option: string) {
    await select.click()
    await this.page.getByRole('option', { name: option, exact: true }).click()
    await this.canvas.waitForRender()
  }

  async type(input: Locator, value: string, end: 'Enter' | 'Escape' | 'Tab' = 'Enter') {
    await input.focus()
    await input.fill(value)
    await input.press(end)
    await this.canvas.waitForRender()
  }

  /** Makes a variable out of a field's own value; `offer` is how the picker words it. */
  async extractVariable(field: Locator, offer: string | RegExp, name: string) {
    await field.getByRole('button', { name: 'Apply variable' }).click()
    const create = this.page.getByRole('button', { name: offer, exact: true })
    // The list previews the variable under the pointer, so rest on the offer before taking it.
    await create.hover()
    await create.click()
    await this.type(this.page.getByPlaceholder('Variable name'), name, 'Tab')
    await this.page.getByRole('button', { name: 'Create', exact: true }).click()
    await this.canvas.waitForRender()
  }

  async applyVariable(field: Locator, name: string) {
    await field.getByRole('button', { name: 'Apply variable' }).click()
    await this.page.getByRole('option', { name }).click()
    // A closed picker stays in the page while it animates out, and the next one must be alone.
    await expect(this.page.getByRole('dialog', { name: 'Apply variable' })).toHaveCount(0)
  }

  async detachVariable(field: Locator) {
    await field.getByRole('button', { name: 'Apply variable' }).click()
    await this.page.getByRole('button', { name: 'Detach variable', exact: true }).click()
  }
}

/** One editor for every test of a file, which then run in order. */
export function usePanel(url = '/', prepare?: (bench: PanelBench) => Promise<void>) {
  const shared: { bench?: PanelBench } = {}
  test.describe.configure({ mode: 'serial' })
  test.beforeAll(async ({ browser }) => {
    shared.bench = await new PanelBench(await browser.newPage()).open(url)
    await prepare?.(shared.bench)
  })
  test.afterAll(() => shared.bench?.page.close())
  return () => {
    if (!shared.bench) throw new Error('The editor opens before the first test')
    return shared.bench
  }
}

/** Runs the tests declared in `run` in the light theme, then the dark one. */
export function inBothThemes(run: (theme: 'light' | 'dark') => void) {
  for (const theme of ['light', 'dark'] as const)
    test.describe(`in the ${theme} theme`, () => {
      test.use({
        storageState: ({ baseURL }, use) => {
          const { origin } = new URL(baseURL ?? '')
          return use({
            cookies: [],
            origins: [{ origin, localStorage: [{ name: 'kalka:theme', value: theme }] }]
          })
        }
      })
      run(theme)
    })
}
