import { expect, test, type Locator, type Page } from '@playwright/test'

import type { NodeType, SceneNode } from '@kalka/scene-graph'

import { CanvasHelper } from '#tests/helpers/canvas'

/** A layer to put in the document before a story starts, with what it holds. */
export type LayerPlan = Partial<Omit<SceneNode, 'id' | 'type' | 'childIds'>> & {
  type: NodeType
  name: string
  holds?: LayerPlan[]
}

/** A point of the browser window, in CSS pixels. */
export interface Point {
  x: number
  y: number
}

/** What a person sees around the canvas: the tool in hand, the zoom and whether panels show. */
export interface View {
  tool: string
  zoom: number
  panX: number
  panY: number
  panels: boolean
}

/** A request the container or a test route refused. The app handles it; it is not an app error. */
const REFUSED_REQUEST = /^Failed to load resource/

/**
 * One open editor and its document, as a person at it would use it: `page` for the keyboard and
 * the panels, `spot`, `drag` and `draw` for the canvas, and reads of what the document holds.
 *
 * `useEditor` opens it once for a spec file and empties the document before each test, so every
 * test stands on its own and runs alone or in any order.
 */
export class EditorSession {
  readonly canvas: CanvasHelper
  /** What the app logged as an error or threw since the test began. */
  readonly crashes: string[] = []

  constructor(readonly page: Page) {
    this.canvas = new CanvasHelper(page)
    page.on('pageerror', (error) => this.crashes.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error' && !REFUSED_REQUEST.test(message.text())) {
        this.crashes.push(message.text())
      }
    })
  }

  /** Presses keys one after the other. `Mod` is the platform's shortcut key. */
  async press(...keys: string[]): Promise<void> {
    for (const key of keys) await this.page.keyboard.press(key.replace('Mod', 'ControlOrMeta'))
  }

  /** Back to an empty first page at 100 %, with the Move tool and nothing open. */
  async startOver(): Promise<void> {
    await this.page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      if (!store) return
      store.state.variablesOpen = false
      // The value editor over a frame closes with its selection.
      store.clearSelection()
    })
    // A popover over a dialog takes the first Escape.
    await expect(async () => {
      await this.page.keyboard.press('Escape')
      await expect(this.page.getByRole('dialog')).toHaveCount(0, { timeout: 250 })
    }).toPass()
    await expect(this.page.getByRole('menu')).toHaveCount(0)
    await this.waitForStillView()
    await this.page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('No open document')
      const [first, ...others] = store.graph.getPages()
      store.switchPage(first.id)
      for (const page of others) store.deletePage(page.id)
      for (const id of first.childIds.slice()) store.graph.deleteNode(id)
      for (const id of Array.from(store.graph.variableCollections.keys()))
        store.graph.removeCollection(id)
      store.renamePage(first.id, 'Page 1')
      store.clearSelection()
      store.setTool('SELECT')
      Object.assign(store.state, { zoom: 1, panX: 0, panY: 0, showUI: true })
      store.requestRender()
    })
    await this.canvas.waitForRender()
    this.crashes.length = 0
  }

  /** Waits until the view stops moving: a zoom or a jump to a layer glides there. */
  async waitForStillView(): Promise<void> {
    await this.page.evaluate(async () => {
      const state = window.kalka?.getStore?.()?.state
      const frame = () => new Promise(requestAnimationFrame)
      const where = () => `${state?.zoom} ${state?.panX} ${state?.panY}`
      let last = where()
      for (let still = 0; still < 5; still++) {
        await frame()
        if (where() !== last) still = -1
        last = where()
      }
    })
  }

  /** Puts layers on the current page, laid out, and returns their ids by name. */
  async arrange(plans: LayerPlan[]): Promise<Record<string, string>> {
    const ids = await this.page.evaluate((all) => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('No open document')
      const byName: Record<string, string> = {}
      const place = (parentId: string, { holds = [], type, ...fields }: LayerPlan) => {
        const { id } = store.graph.createNode(type, parentId, fields)
        byName[fields.name] = id
        for (const child of holds) place(id, child)
        if (fields.layoutMode && fields.layoutMode !== 'NONE') store.runLayoutForNode(id)
      }
      for (const plan of all) place(store.state.currentPageId, plan)
      store.requestRender()
      return byName
    }, plans)
    await this.canvas.waitForRender()
    return ids
  }

  /** Changes fields of a layer, as an edit made earlier would have. */
  async change(id: string, fields: Partial<SceneNode>): Promise<void> {
    await this.page.evaluate(
      ([layer, next]) => window.kalka?.getStore?.()?.graph.updateNode(layer, next),
      [id, fields] as const
    )
    await this.canvas.waitForRender()
  }

  /** Selects layers by id, as clicking their rows would. */
  async select(...ids: string[]): Promise<void> {
    await this.page.evaluate((wanted) => window.kalka?.getStore?.()?.select(wanted), ids)
    await expect.poll(() => this.selection()).toEqual(ids)
  }

  /** The ids of the selected layers. */
  selection(): Promise<string[]> {
    return this.page.evaluate(() => [...(window.kalka?.getStore?.()?.state.selectedIds ?? [])])
  }

  /** The layers directly on the current page, bottom one first. */
  layers(): Promise<SceneNode[]> {
    return this.page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('No open document')
      return store.graph
        .getChildren(store.state.currentPageId)
        .map((node) => ({ ...node, textPicture: null }))
    })
  }

  /** The fields of one layer, which must exist. */
  layer(id: string): Promise<SceneNode> {
    return this.page.evaluate((wanted) => {
      const node = window.kalka?.getStore?.()?.graph.getNode(wanted)
      if (!node) throw new Error(`Layer ${wanted} is gone`)
      return { ...node, textPicture: null }
    }, id)
  }

  /** The only selected layer. */
  async selected(): Promise<SceneNode> {
    const ids = await this.selection()
    if (ids.length !== 1) throw new Error(`Expected one selected layer, found ${ids.length}`)
    return this.layer(ids[0])
  }

  /** The document's pages in order, and which one is open. */
  pages(): Promise<{ id: string; name: string; open: boolean }[]> {
    return this.page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('No open document')
      const { currentPageId } = store.state
      return store.graph
        .getPages()
        .map(({ id, name }) => ({ id, name, open: id === currentPageId }))
    })
  }

  view(): Promise<View> {
    return this.page.evaluate(() => {
      const state = window.kalka?.getStore?.()?.state
      if (!state) throw new Error('No open document')
      const { zoom, panX, panY, showUI } = state
      return { tool: state.activeTool, zoom, panX, panY, panels: showUI }
    })
  }

  /** Looks at the document from another zoom, without a gesture. */
  async lookAt(view: Partial<Pick<View, 'zoom' | 'panX' | 'panY'>>): Promise<void> {
    await this.page.evaluate((next) => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('No open document')
      Object.assign(store.state, next)
      store.requestRender()
    }, view)
    await this.canvas.waitForRender()
  }

  /** Where a point of the current page is in the window. */
  async spot(x: number, y: number): Promise<Point> {
    const box = await boxOf(this.canvas.canvas)
    const { zoom, panX, panY } = await this.view()
    // The panels may leave the canvas between two pixels, where the pointer cannot start from.
    const [left, top] = [Math.round(box.x), Math.round(box.y)]
    return { x: left + x * zoom + panX, y: top + y * zoom + panY }
  }

  /** Clicks a point of the current page. */
  async click(x: number, y: number, button: 'left' | 'right' = 'left'): Promise<void> {
    const at = await this.spot(x, y)
    await this.page.mouse.click(at.x, at.y, { button })
  }

  /** Drags from one point of the current page to another. */
  async drag(from: Point, to: Point, steps = 8): Promise<void> {
    const start = await this.spot(from.x, from.y)
    const end = await this.spot(to.x, to.y)
    await this.page.mouse.move(start.x, start.y)
    await this.page.mouse.down()
    await this.page.mouse.move(end.x, end.y, { steps })
    await this.page.mouse.up()
    await this.canvas.waitForRender()
  }

  /** Double-clicks a point of the current page. */
  async doubleClick(x: number, y: number): Promise<void> {
    const at = await this.spot(x, y)
    await this.page.mouse.dblclick(at.x, at.y)
  }

  /** Draws a shape with its tool key, `r` for a rectangle, and returns the new layer. */
  async draw(toolKey: string, x: number, y: number, width: number, height: number) {
    await this.press(toolKey)
    await this.drag({ x, y }, { x: x + width, y: y + height })
    return this.selected()
  }

  /** Fails if the app logged an error or threw since the test began. */
  expectNoCrash(): void {
    expect(this.crashes).toEqual([])
  }
}

/** Opens the editor in a page of a test's own, for a story that needs a fresh browser. */
export async function openEditor(page: Page, url = '/?test'): Promise<EditorSession> {
  const session = new EditorSession(page)
  await page.goto(url)
  await session.canvas.waitForInit()
  return session
}

/** The box of an element that must be on screen. */
export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('The element is not on screen')
  return box
}

/**
 * Opens the editor for a spec file. Each test starts on an empty document, and fails if the app
 * logged an error while it ran.
 */
export function useEditor(url = '/?test'): EditorSession {
  let session: EditorSession | undefined

  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage()
    session = new EditorSession(page)
    await page.goto(url)
    await session.canvas.waitForInit()
  })
  test.beforeEach(() => session?.startOver())
  test.afterEach(() => session?.expectNoCrash())
  test.afterAll(() => session?.page.close())

  // The specs hold this before the page exists, so each use reads the session of the moment.
  return new Proxy({} as EditorSession, {
    get(_, key) {
      if (!session) throw new Error('The editor opens once the first test starts')
      const value: unknown = Reflect.get(session, key, session)
      return typeof value === 'function' ? value.bind(session) : value
    }
  })
}
