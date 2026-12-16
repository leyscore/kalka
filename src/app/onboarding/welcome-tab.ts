import { pixelAvatarGrid } from '@/app/collab/avatar'
import { applyImportedDocument } from '@/app/document/io/imported-document'
import { keepRecoveryElsewhere } from '@/app/document/recovery/kept-elsewhere'
import { playWelcomeCue } from '@/app/onboarding/sound'
import { revealOnCanvas } from '@/app/presence/canvas-scene'
import { addAgent, presenceOf } from '@/app/presence/registry'
import { agentAnimationsEnabled } from '@/app/shell/motion'
import { closeTab, createTab, getTabById, switchTab } from '@/app/tabs'

import {
  AGENT_DOT,
  creatureColor,
  welcomeDocumentHTML,
  type WelcomeAgentState,
  type WelcomeBoard,
  type WelcomeDocumentText
} from './board/html'
import { arrangeWelcomeGraph, type WelcomeLayers, type WelcomeTextKey } from './board/layers'
import { NIGHT, WELCOME_BOARD_WIDTH } from './board/palette'
import { boardContent, planBoardReveal } from './board/reveal'
import { solidFill, welcomeDocument, type WelcomeDocument } from './welcome-document'

/** The name Kalka's own agent goes by while it draws the welcome. */
const AGENT_NAME = 'Kalka'
/** The room the canvas keeps around a frame it fits in view, as `zoomToBounds` does. */
const FIT_PADDING = 80
/** The space kept between a fitted frame and the guide. */
const GUIDE_GAP = 24

let opening: Promise<void> | null = null
const timers = new Set<ReturnType<typeof setTimeout>>()

function later(ms: number, run: () => void): void {
  const timer = setTimeout(() => {
    timers.delete(timer)
    run()
  }, ms)
  timers.add(timer)
}

/**
 * Opens the welcome's own tab, drawn from the answers so far, with every frame still empty: each
 * one draws when the person arrives on it. A second call while one is opening waits for it.
 */
export function openWelcomeTab(text: WelcomeDocumentText): Promise<void> {
  const open = welcomeDocument.value
  if (open && getTabById(open.tabId)) {
    switchTab(open.tabId)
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
  // The frames start as empty night skies: their layers draw in when the person gets there.
  for (const board of Object.values(layers.boards))
    for (const id of boardContent(graph, board)) graph.updateNode(id, { visible: false })
  const tab = createTab()
  const { store } = tab
  // The welcome is drawn again on demand, so a reload or quit halfway leaves nothing to recover.
  keepRecoveryElsewhere(store.state, true)
  await store.canvasReady
  await applyImportedDocument(store, graph)
  store.state.documentName = text.documentName
  const pageId = store.graph.getPages().at(0)?.id
  if (pageId) await store.switchPage(pageId)
  const agent = addAgent(store, 'chat', undefined, AGENT_NAME)
  // The welcome moves the view itself: following the agent as it draws would undo each glide.
  presenceOf(store).declined.add(agent.id)
  welcomeDocument.value = { tabId: tab.id, store, layers, agent, drawn: new Set() }
}

/**
 * Glides the canvas to a step's frame, fitted in the part of the canvas the guide leaves free,
 * left of `guideLeft` on screen, and draws the frame if it is not drawn yet.
 */
export function focusWelcomeBoard(
  board: WelcomeBoard,
  guideLeft = Infinity,
  /** Behind the welcome's film: the camera lands at once and the frame waits to be drawn. */
  options: { still?: boolean } = {}
): void {
  const doc = welcomeDocument.value
  const id = doc?.layers.boards[board]
  const node = doc && id ? doc.store.graph.getNode(id) : undefined
  if (!doc || !id || !node) return
  const { store } = doc
  store.clearSelection()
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
    animate: !options.still
  })
  if (!options.still) drawWelcomeBoard(doc, board)
}

/** Kalka's agent draws a frame: its layers come in one after another, its cursor on each. */
function drawWelcomeBoard(doc: WelcomeDocument, board: WelcomeBoard): void {
  if (doc.drawn.has(board)) return
  doc.drawn.add(board)
  const { store, agent } = doc
  const boardId = doc.layers.boards[board]
  for (const id of boardContent(store.graph, boardId)) store.graph.updateNode(id, { visible: true })
  store.requestRender()
  if (!agentAnimationsEnabled.value) return
  const { steps, path } = planBoardReveal(store.graph, boardId)
  revealOnCanvas(store, steps)
  const pageId = store.state.currentPageId
  const pointAt = (id: string) => {
    const node = store.graph.getNode(id)
    if (!node) return null
    const at = store.graph.getAbsolutePosition(id)
    return { x: at.x + Math.min(node.width, 40), y: at.y + node.height / 2, pageId }
  }
  agent.update({ status: 'editing', pageId, cursor: pointAt(boardId) ?? undefined })
  for (const { id, at } of path) {
    later(at, () => {
      const cursor = pointAt(id)
      if (!cursor) return
      agent.update({ cursor })
      playWelcomeCue('tick')
    })
  }
  const end = steps.reduce((last, step) => Math.max(last, step.delay + step.duration), 0)
  later(end + 300, () => agent.update({ status: 'idle' }))
}

function current(): { doc: WelcomeDocument; layers: WelcomeLayers } | null {
  const doc = welcomeDocument.value
  return doc ? { doc, layers: doc.layers } : null
}

/** An answer drawn on its text layer. */
export function setWelcomeText(key: WelcomeTextKey, value: string): void {
  const found = current()
  const id = found?.layers[key]
  if (!found || !id) return
  const node = found.doc.store.graph.getNode(id)
  if (!node || node.text === value) return
  found.doc.store.graph.updateNode(id, { text: value })
  found.doc.store.requestRender()
}

/** The person's creature and cursor, redrawn for a new name. */
export function setWelcomeCreature(name: string): void {
  const found = current()
  if (!found) return
  const { graph } = found.doc.store
  const color = creatureColor(name)
  const cells = pixelAvatarGrid(name).flat()
  found.layers.portrait.forEach((id, index) => {
    graph.updateNode(id, { fills: [solidFill(cells[index] ? color : 'transparent')] })
  })
  if (found.layers.cursorTagFrame)
    graph.updateNode(found.layers.cursorTagFrame, { fills: [solidFill(color)] })
  const pointer = found.layers.pointer
  const paint = (id: string): void => {
    const node = graph.getNode(id)
    if (node && node.fills.length > 0) graph.updateNode(id, { fills: [solidFill(color)] })
    for (const child of graph.getChildren(id)) paint(child.id)
  }
  if (pointer) paint(pointer)
  found.doc.store.requestRender()
}

/** A design kind picked or put back: its tile lights up in the mark's blue. */
export function setWelcomeDesign(id: string, selected: boolean): void {
  const found = current()
  const tile = found?.layers.designs[id]
  if (!found || !tile) return
  const { graph } = found.doc.store
  const node = graph.getNode(tile)
  if (!node) return
  const border = solidFill(selected ? NIGHT.blue : NIGHT.line).color
  const changed = node.strokes.some((stroke) => stroke.color.b !== border.b)
  graph.updateNode(tile, {
    fills: [solidFill(selected ? NIGHT.cardOn : NIGHT.card)],
    strokes: node.strokes.map((stroke) => ({ ...stroke, color: border }))
  })
  if (selected && changed && agentAnimationsEnabled.value) {
    // The tile draws itself again, the way it would if an agent had just made it.
    const steps = graph.getChildren(tile).map((child, index) => ({
      id: child.id,
      kind: 'appear' as const,
      delay: index * 90,
      duration: 420
    }))
    revealOnCanvas(found.doc.store, steps)
  }
  found.doc.store.requestRender()
}

/** What the welcome found of one agent, on its card. */
export function setWelcomeAgent(id: string, status: string, state: WelcomeAgentState): void {
  const found = current()
  if (!found) return
  const { graph } = found.doc.store
  const text = found.layers.agentStatus[id]
  if (text && graph.getNode(text)?.text !== status) graph.updateNode(text, { text: status })
  const dot = found.layers.agentDots[id]
  if (dot) graph.updateNode(dot, { fills: [solidFill(AGENT_DOT[state])] })
  found.doc.store.requestRender()
}

/** Leaving the welcome takes its tab away: it was drawn for the welcome, not saved anywhere. */
export async function closeWelcomeTab(): Promise<void> {
  await opening
  for (const timer of timers) clearTimeout(timer)
  timers.clear()
  const doc = welcomeDocument.value
  welcomeDocument.value = null
  if (!doc) return
  doc.agent.remove()
  await closeTab(doc.tabId, 'discard')
}
