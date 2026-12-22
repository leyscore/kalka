import type { Page } from '@playwright/test'

/** The document in a page, as a test of its agent looks at it and prepares it. */
export class AgentCanvas {
  constructor(readonly page: Page) {}

  /** Asked for each time: a reload makes a new one. */
  store() {
    return this.page.evaluateHandle(() => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('No document is open')
      return store
    })
  }

  /** An empty page seen at 100 % from its corner, which stays put whatever the agent does. */
  async clear(): Promise<void> {
    const follow = this.page.getByTestId('chat-follow-agents')
    await this.page.getByRole('button', { name: 'Conversation actions' }).click()
    if ((await follow.getAttribute('aria-checked')) === 'true') await follow.click()
    else await this.page.keyboard.press('Escape')
    const store = await this.store()
    await store.evaluate((editor) => {
      const layers = editor.graph.getChildren(editor.state.currentPageId).map(({ id }) => id)
      for (const id of layers) editor.graph.deleteNode(id)
      editor.clearSelection()
      editor.undo.clear()
      editor.requestRender()
    })
    await this.look({ panX: 0, panY: 0, zoom: 1 })
  }

  async look(view: { panX: number; panY: number; zoom: number }): Promise<void> {
    const store = await this.store()
    await store.evaluate((editor, wanted) => {
      Object.assign(editor.state, wanted)
      editor.requestRepaint()
    }, view)
  }

  /** What the drafts on the page in view hold, in one string; empty without any. */
  async preview(): Promise<string> {
    const drafts = await this.page.locator('iframe[data-kalka-ghost]').evaluateAll((frames) =>
      frames.map((frame) => {
        const drawn = frame instanceof HTMLIFrameElement ? frame.contentDocument?.body : null
        return `${frame.getAttribute('data-kalka-ghost')}=${drawn?.innerHTML ?? ''}`
      })
    )
    return drafts.join(',')
  }

  /** The layers right on a page, by default the one in view, and whether Undo has something. */
  async document(pageId?: string): Promise<{ children: string[]; undo: boolean }> {
    const store = await this.store()
    return store.evaluate(({ graph, state, undo }, id) => {
      const page = graph.getNode(id ?? state.currentPageId)
      return { children: [...(page?.childIds ?? [])], undo: undo.canUndo }
    }, pageId)
  }

  /** Every layer of the page in view, whole. */
  async everything() {
    const store = await this.store()
    return store.evaluate((editor) => ({
      nodes: [...editor.snapshotPage()],
      undo: editor.undo.canUndo
    }))
  }

  async undo(): Promise<void> {
    const store = await this.store()
    await store.evaluate((editor) => editor.undoAction())
  }

  /** Adds a layer to the page in view, and gives its ID. */
  async add(
    type: 'FRAME' | 'RECTANGLE',
    props: { name: string; x?: number; y?: number; width?: number; height?: number }
  ): Promise<string> {
    const store = await this.store()
    return store.evaluate(
      (editor, layer) => {
        const { id } = editor.graph.createNode(layer.type, editor.state.currentPageId, layer.props)
        editor.requestRender()
        return id
      },
      { type, props }
    )
  }

  async select(...ids: string[]): Promise<void> {
    const store = await this.store()
    await store.evaluate((editor, wanted) => editor.select(wanted), ids)
  }

  async pageInView(): Promise<string> {
    const store = await this.store()
    return store.evaluate(({ state }) => state.currentPageId)
  }

  /** Adds a page, and stays where it is. */
  async addPage(name: string): Promise<string> {
    const store = await this.store()
    return store.evaluate(({ graph }, title) => graph.addPage(title).id, name)
  }

  async goTo(pageId: string): Promise<void> {
    const store = await this.store()
    await store.evaluate((editor, id) => editor.switchPage(id), pageId)
  }
}
