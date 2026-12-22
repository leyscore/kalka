import type { Page } from '@playwright/test'

import { editorStore } from '../editor/store'

/** Empties the page and stops the view from following agents, so pictures of it can be compared. */
export async function setupCanvas(page: Page): Promise<void> {
  const following = page
    .getByTestId('chat-follow-agents')
    .and(page.locator('[aria-pressed="true"]'))
  if ((await following.count()) > 0) await following.click()
  const store = await editorStore(page)
  await store.evaluate((editor) => {
    const { graph, state } = editor
    for (const { id } of graph.getChildren(state.currentPageId)) graph.deleteNode(id)
    editor.clearSelection()
    editor.undo.clear()
    Object.assign(state, { panX: 0, panY: 0, zoom: 1 })
    editor.requestRender()
  })
}

/** What the canvas shows of designs still being written, on this page; empty when nothing. */
export function previewKey(page: Page): Promise<string> {
  const previews = page.locator('iframe[data-kalka-ghost]')
  return previews.evaluateAll((frames: HTMLIFrameElement[]) => {
    const drawn = (frame: HTMLIFrameElement) => frame.contentDocument?.body?.innerHTML ?? ''
    return frames.map((frame) => `${frame.dataset.kalkaGhost}=${drawn(frame)}`).join(',')
  })
}

/** Everything on the page on screen, and whether there is something to undo. */
export async function documentSnapshot(page: Page) {
  const store = await editorStore(page)
  return store.evaluate((editor) => ({
    nodes: [...editor.snapshotPage()],
    undo: editor.undo.canUndo
  }))
}

/** What is directly on a page, the one on screen by default, and whether there is an undo. */
export async function documentState(page: Page, pageId?: string) {
  const store = await editorStore(page)
  return store.evaluate(({ graph, state, undo }, id = state.currentPageId) => {
    const children = graph.getNode(id)?.childIds ?? []
    return { children, undo: undo.canUndo }
  }, pageId)
}

/** Adds a page and stays on the one on screen; gives the ids of both. */
export async function addPage(page: Page, name: string) {
  const store = await editorStore(page)
  return store.evaluate(({ graph, state }, pageName) => {
    const { id: added } = graph.addPage(pageName)
    return { added, current: state.currentPageId }
  }, name)
}

export async function switchPage(page: Page, pageId: string): Promise<void> {
  const store = await editorStore(page)
  await store.evaluate((editor, id) => editor.switchPage(id), pageId)
}
