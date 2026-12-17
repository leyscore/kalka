import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { recordDecision, removeDecision, restoreDecision } from '@/app/project/decisions'
import type { ProjectDecision } from '@/app/project/decisions'

import { VERSION_GAP } from './frames'
import { liveFrames, updateVersionSet, type VersionSet } from './set'

/** What the journal entry and the page of set-aside versions are called, in the person's language. */
export interface KeepLabels {
  /** The page the versions not kept go to. */
  discardedPage: string
  /** The journal entry's title, from what the person asked. */
  decisionTitle: (request: string) => string
  /** The screen the versions were copies of, as the journal names it once set aside. */
  original: (name: string) => string
  /** Why, when every version is kept. */
  keptAll: string
}

function discardedPage(graph: SceneGraph, name: string): SceneNode {
  return graph.getPages().find((page) => page.name === name) ?? graph.addPage(name)
}

/** Sets artboards aside on a page, in a row under what it already holds. */
function setAside(graph: SceneGraph, page: SceneNode, nodes: readonly SceneNode[]): void {
  const existing = graph.getChildren(page.id)
  let x = 0
  const y =
    existing.length > 0 ? Math.max(...existing.map((node) => node.y + node.height)) + 200 : 0
  for (const node of nodes) {
    graph.reparentNode(node.id, page.id)
    graph.updateNode(node.id, { x, y })
    x += node.width + VERSION_GAP
  }
}

/**
 * Keeps one version: the others, and the screen they were versions of, go to a page of
 * versions set aside, so nothing is lost, and the kept one takes the screen's place and name.
 * One undo step, which also brings the choice back; the decision goes in the project's journal.
 */
export function keepVersion(
  store: EditorStore,
  set: VersionSet,
  frameId: string,
  labels: KeepLabels
): boolean {
  const graph = store.graph
  const frames = liveFrames(store, set)
  const kept = frames.find((frame) => frame.id === frameId)
  if (!kept) return false
  const original = set.originalId ? graph.getNode(set.originalId) : undefined
  const originalName = original?.name ?? ''
  const others = frames.filter((frame) => frame !== kept)

  const finish = store.captureDocumentChange(set.pageId)
  const page = discardedPage(graph, labels.discardedPage)
  const aside = others.flatMap((frame) => graph.getNode(frame.id) ?? [])
  if (original && original.parentId === set.pageId) {
    const { x, y } = original
    setAside(graph, page, [original, ...aside])
    graph.updateNode(kept.id, { x, y, name: original.name })
  } else {
    setAside(graph, page, aside)
  }
  store.runLayoutForNode(set.pageId)
  const change = finish()

  let decision: ProjectDecision | null = recordDecision(store, {
    title: labels.decisionTitle(set.request),
    chosen: kept.label,
    rejected: [
      ...others.map((frame) => frame.label),
      ...(original ? [labels.original(originalName)] : [])
    ],
    nodeIds: [kept.id],
    source: 'versions'
  })
  updateVersionSet(store, set.id, { status: 'decided' })
  store.pushUndoStep({
    label: 'Keep version',
    forward: () => {
      store.restoreDocumentChange(change, 'after')
      updateVersionSet(store, set.id, { status: 'decided' })
      if (decision) restoreDecision(store, decision)
    },
    inverse: () => {
      store.restoreDocumentChange(change, 'before')
      updateVersionSet(store, set.id, { status: 'ready' })
      if (decision) decision = removeDecision(store, decision.id) ?? decision
    }
  })
  store.select([kept.id])
  store.requestRender()
  return true
}

/** Keeps every version: the set is settled where it is, and the journal says so. One undo step. */
export function keepAllVersions(store: EditorStore, set: VersionSet, labels: KeepLabels): boolean {
  const frames = liveFrames(store, set)
  if (frames.length === 0) return false
  let decision: ProjectDecision | null = recordDecision(store, {
    title: labels.decisionTitle(set.request),
    chosen: frames.map((frame) => frame.label).join(', '),
    why: labels.keptAll,
    nodeIds: frames.map((frame) => frame.id),
    source: 'versions'
  })
  updateVersionSet(store, set.id, { status: 'decided' })
  store.pushUndoStep({
    label: 'Keep all versions',
    forward: () => {
      updateVersionSet(store, set.id, { status: 'decided' })
      if (decision) restoreDecision(store, decision)
    },
    inverse: () => {
      updateVersionSet(store, set.id, { status: 'ready' })
      if (decision) decision = removeDecision(store, decision.id) ?? decision
    }
  })
  return true
}

/**
 * Puts a set away without a choice, as the bar's close button does: versions the agent left
 * empty are taken off the canvas, the written ones stay as ordinary artboards. One undo step.
 */
export function dismissVersionSet(store: EditorStore, set: VersionSet): void {
  const graph = store.graph
  const empty = liveFrames(store, set).filter(
    (frame) => (graph.getNode(frame.id)?.childIds.length ?? 0) === 0
  )
  const finish = empty.length > 0 ? store.captureDocumentChange(set.pageId) : null
  for (const frame of empty) graph.deleteNode(frame.id)
  const change = finish?.()
  updateVersionSet(store, set.id, { status: 'decided' })
  store.pushUndoStep({
    label: 'Dismiss versions',
    forward: () => {
      if (change) store.restoreDocumentChange(change, 'after')
      updateVersionSet(store, set.id, { status: 'decided' })
    },
    inverse: () => {
      if (change) store.restoreDocumentChange(change, 'before')
      updateVersionSet(store, set.id, { status: 'ready' })
    }
  })
  store.requestRender()
}
