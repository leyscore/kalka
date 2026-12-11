import { applyImportedDocument } from '@/app/document/io/imported-document'
import { closeTab, getTabById, switchTab, createTab } from '@/app/tabs'

import {
  arrangeWelcomeGraph,
  solidFill,
  WELCOME_BOARD_WIDTH,
  WELCOME_COLORS,
  welcomeDocument,
  welcomeDocumentHTML,
  type WelcomeAgentState,
  type WelcomeBoard,
  type WelcomeDocumentText,
  type WelcomeLayers
} from './welcome-document'

let opening: Promise<void> | null = null

/**
 * Opens the welcome's own tab, drawn from the answers so far. A second call while one is opening
 * waits for it; the tab is never opened twice.
 */
export function openWelcomeTab(text: WelcomeDocumentText): Promise<void> {
  const current = welcomeDocument.value
  if (current && getTabById(current.tabId)) {
    switchTab(current.tabId)
    return Promise.resolve()
  }
  opening ??= build(text).finally(() => {
    opening = null
  })
  return opening
}

async function build(text: WelcomeDocumentText): Promise<void> {
  const { browserHTMLToSceneGraph } = await import('@kalka/dom-css/browser')
  const graph = await browserHTMLToSceneGraph(welcomeDocumentHTML(text), {
    pageName: text.documentName,
    compute: { viewportWidth: WELCOME_BOARD_WIDTH }
  })
  const layers = arrangeWelcomeGraph(graph, text)
  const tab = createTab()
  const { store } = tab
  await store.canvasReady
  await applyImportedDocument(store, graph)
  store.state.documentName = text.documentName
  const pageId = store.graph.getPages()[0]?.id
  if (pageId) await store.switchPage(pageId)
  welcomeDocument.value = { tabId: tab.id, store, layers }
}

/** The room the canvas keeps around a frame it fits in view, as `zoomToBounds` does. */
const FIT_PADDING = 80
/** The space kept between a fitted frame and the guide. */
const GUIDE_GAP = 24

/**
 * Glides the canvas to a step's frame, selected as a designer would select it, fitted in the part
 * of the canvas the guide leaves free, left of `guideLeft` on screen.
 */
export function focusWelcomeBoard(board: WelcomeBoard, guideLeft = Infinity): void {
  const doc = welcomeDocument.value
  const id = doc?.layers.boards[board]
  const node = doc && id ? doc.store.graph.getNode(id) : undefined
  if (!doc || !id || !node) return
  const { store } = doc
  store.select([id])
  const center = store.viewportCanvasCenter()
  const width = center.x * 2
  const height = center.y * 2
  const canvasRight = store.viewportScreenCenter().x + center.x
  const covered = Math.max(0, canvasRight - guideLeft + GUIDE_GAP)
  const free = Math.max(width - covered, width / 2)
  const zoom = Math.min(
    free / (node.width + FIT_PADDING * 2),
    height / (node.height + FIT_PADDING * 2),
    1
  )
  // Widening the frame by the covered part, in canvas units, fits it in the free part alone.
  const extra = (width - free) / zoom
  store.zoomToBounds(node.x, node.y, node.x + node.width + extra, node.y + node.height, zoom, {
    animate: true
  })
}

function layers(): {
  doc: NonNullable<typeof welcomeDocument.value>
  layers: WelcomeLayers
} | null {
  const doc = welcomeDocument.value
  return doc ? { doc, layers: doc.layers } : null
}

/** An answer drawn on its text layer; empty answers show the hint they replace. */
export function setWelcomeText(
  key: 'greeting' | 'name' | 'role' | 'job' | 'team',
  value: string
): void {
  const found = layers()
  const id = found?.layers[key]
  if (!found || !id) return
  const node = found.doc.store.graph.getNode(id)
  if (!node || node.text === value) return
  found.doc.store.graph.updateNode(id, { text: value })
  found.doc.store.requestRender()
}

/** A design kind picked or put back: its tile takes the mark's blue outline. */
export function setWelcomeDesign(id: string, selected: boolean): void {
  const found = layers()
  const tile = found?.layers.designs[id]
  if (!found || !tile) return
  const fill = selected ? WELCOME_COLORS.tint : WELCOME_COLORS.card
  const stroke = selected ? WELCOME_COLORS.blue : WELCOME_COLORS.card
  const node = found.doc.store.graph.getNode(tile)
  if (!node) return
  found.doc.store.graph.updateNode(tile, {
    fills: [solidFill(fill)],
    strokes: node.strokes.map((s) => ({ ...s, color: solidFill(stroke).color }))
  })
  found.doc.store.requestRender()
}

/** What the welcome found of one agent, on its card. */
export function setWelcomeAgent(id: string, status: string, state: WelcomeAgentState): void {
  const found = layers()
  if (!found) return
  const { graph } = found.doc.store
  const text = found.layers.agentStatus[id]
  if (text && graph.getNode(text)?.text !== status) graph.updateNode(text, { text: status })
  const dot = found.layers.agentDots[id]
  if (dot) graph.updateNode(dot, { fills: [solidFill(WELCOME_COLORS.dot[state])] })
  found.doc.store.requestRender()
}

/** Leaving the welcome takes its tab away: it was drawn for the welcome, not saved anywhere. */
export async function closeWelcomeTab(): Promise<void> {
  await opening
  const doc = welcomeDocument.value
  welcomeDocument.value = null
  if (doc) await closeTab(doc.tabId, 'discard')
}
