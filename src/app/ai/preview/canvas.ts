import { noop } from '@vueuse/core'
import { uniq } from 'es-toolkit/array'
import { watch } from 'vue'

import {
  frameSheet,
  HTML_PAGE_WIDTH,
  inheritedStyle,
  resolveRenderPlacement,
  stageJSXPreview,
  type StagedJSXPreview
} from '@kalka/core/design-jsx'
import { computeContentBounds } from '@kalka/core/io'
import type { JSXPreviewNode } from '@kalka/design-jsx'
import { previewHTML } from '@kalka/dom-css/import'
import type { SceneGraph } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'

import {
  getActiveEditorStoreOrNull,
  useActiveEditorStoreRef,
  type EditorStore
} from '@/app/editor/active-store'
import { loadFont } from '@/app/editor/fonts'
import { hideScenePreview, showScenePreview } from '@/app/presence/canvas-scene'
import { MAX_OUTLINE } from '@/app/presence/schema'

import { createPreviewController, type PreviewArtifact } from './controller'
import { draftCSS, draftFontFaces } from './fonts'
import type { HTMLPreviewInput, RenderPreviewInput } from './input'

interface PreviewTarget {
  graph: SceneGraph
  pageId: string
}

const MAX_RENDERED_PREVIEW_NODES = 500

/** Where streamed JSX is being built, in world coordinates: its newest element, and outlines. */
export interface PreviewFocus {
  cursor: Vector
  outline: Rect[]
}

function nodeRect(graph: SceneGraph, nodeId: string): Rect | null {
  const bounds = computeContentBounds(graph, [nodeId])
  if (!bounds) return null
  return {
    x: bounds.minX,
    y: bounds.minY,
    width: bounds.maxX - bounds.minX,
    height: bounds.maxY - bounds.minY
  }
}

/** The element that appeared last: the source's last element is the end of the last-child chain. */
function newestElement(graph: SceneGraph, rootIds: readonly string[]): string | undefined {
  const rootId = rootIds.at(-1)
  let node = rootId ? graph.getNode(rootId) : undefined
  while (node) {
    const last = node.childIds.at(-1)
    const child = last ? graph.getNode(last) : undefined
    if (!child) return node.id
    node = child
  }
  return undefined
}

/** The cursor at the newest element's trailing corner, and outlines of the JSX and that element. */
export function previewFocus(staged: Pick<StagedJSXPreview, 'graph' | 'renderedIds'>) {
  const newest = newestElement(staged.graph, staged.renderedIds)
  const newestRect = newest ? nodeRect(staged.graph, newest) : null
  if (!newest || !newestRect) return null
  const outlined = uniq([...staged.renderedIds, newest]).slice(-MAX_OUTLINE)
  const outline = outlined.flatMap((id) => nodeRect(staged.graph, id) ?? [])
  // The trailing corner, where content grows, so the agent's name sits beside what it writes.
  const cursor = { x: newestRect.x + newestRect.width, y: newestRect.y + newestRect.height }
  return { cursor, outline } satisfies PreviewFocus
}

function countNodes(tree: JSXPreviewNode): number {
  return (
    1 +
    tree.children.reduce(
      (count, child) => count + (typeof child === 'string' ? 0 : countNodes(child)),
      0
    )
  )
}

export interface CanvasPreviewOptions {
  /** Told where each shown preview is being built, so the agent can point there. */
  onFocus?: (focus: PreviewFocus) => void
  /**
   * Show previews only while this document is the active tab, and drop them when another tab
   * becomes active, as the chat's own preview does. A room shows its peers' previews whenever
   * the document's canvas is drawn, which is also true of several documents on one page.
   */
  activeTabOnly?: boolean
}

/**
 * Bind speculative pictures to this editor. Previews belong to `pageId()`, the run's page:
 * the renderer shows them only while that page is on screen, so page switches hide them.
 */
export function createCanvasPreview(
  store: EditorStore,
  pageId: () => string,
  { onFocus, activeTabOnly = true }: CanvasPreviewOptions = {}
) {
  let subscriptions: (() => void)[] = []
  /** Several previewers can draw in one document, such as a room's peers' agents. */
  const previewer = crypto.randomUUID()

  const isShown = () => !activeTabOnly || getActiveEditorStoreOrNull() === store
  /** Faces a draft asked for, each loaded once; a loaded face reaches the preview's frame. */
  const requestedFaces = new Set<string>()

  function loadDraftFonts(fragment: DocumentFragment): void {
    for (const { family, style } of draftFontFaces(draftCSS(fragment))) {
      const key = `${family}\0${style}`
      if (requestedFaces.has(key)) continue
      requestedFaces.add(key)
      // A face that cannot load leaves the fallback; the committed layers report it.
      loadFont(family, style).catch(noop)
    }
  }

  function isCurrent(target: PreviewTarget): boolean {
    return (
      isShown() &&
      store.graph === target.graph &&
      store.graph.getNode(target.pageId)?.type === 'CANVAS'
    )
  }

  function unsubscribe(): void {
    for (const stop of subscriptions) stop()
    subscriptions = []
  }

  function capture(): PreviewTarget | null {
    if (!isShown()) return null
    if (subscriptions.length === 0) {
      subscriptions = [
        store.onEditorEvent('graph:replaced', () => controller.clear()),
        // Edits, including an earlier render call committing, restage previews on the new document.
        store.onEditorEvent('node:created', () => controller.invalidate()),
        store.onEditorEvent('node:updated', () => controller.invalidate()),
        store.onEditorEvent('node:deleted', () => controller.invalidate()),
        store.onEditorEvent('node:reparented', () => controller.invalidate()),
        store.onEditorEvent('node:reordered', () => controller.invalidate())
      ]
      if (activeTabOnly) {
        subscriptions.push(
          watch(
            useActiveEditorStoreRef(),
            (active) => {
              if (active !== store) controller.clear()
            },
            { flush: 'sync' }
          )
        )
      }
    }
    return { graph: store.graph, pageId: pageId() }
  }

  /** The staged layers as DOM over the DOM scene, under one key per call so updates redraw in place. */
  function domArtifact(
    target: PreviewTarget,
    staged: StagedJSXPreview,
    callId: string
  ): PreviewArtifact {
    const focus = previewFocus(staged)
    const preview = {
      key: `${previewer}:${callId}`,
      graph: staged.graph,
      pageId: target.pageId,
      nodeIds: staged.nodeIds,
      replaceId: staged.replaceId,
      insertIndex: staged.insertIndex
    }
    let disposed = false
    return {
      show() {
        if (disposed || !isCurrent(target)) return
        showScenePreview(store, preview)
        if (focus) onFocus?.(focus)
      },
      dispose() {
        disposed = true
        hideScenePreview(store, preview)
      }
    }
  }

  async function build(
    target: PreviewTarget,
    tree: JSXPreviewNode,
    input: RenderPreviewInput,
    signal: AbortSignal,
    callId: string
  ): Promise<PreviewArtifact | null> {
    if (countNodes(tree) > MAX_RENDERED_PREVIEW_NODES) return null
    const staged = await stageJSXPreview(target.graph, tree, input, target.pageId, signal)
    if (!staged) return null
    return domArtifact(target, staged, callId)
  }

  function buildHTML(
    target: PreviewTarget,
    input: HTMLPreviewInput,
    callId: string
  ): PreviewArtifact | null {
    const { graph, pageId } = target
    const placement = resolveRenderPlacement(graph, input, pageId)
    if (placement.pageId !== pageId) return null
    const parent = placement.parentId === pageId ? undefined : graph.getNode(placement.parentId)
    const origin = parent ? graph.getAbsolutePosition(parent.id) : { x: 0, y: 0 }
    const fragment = previewHTML(
      document,
      `<style>${frameSheet(graph, placement.parentId)}</style>${input.html}`
    )
    if (!fragment) return null
    loadDraftFonts(fragment)
    const preview = {
      key: `${previewer}:${callId}`,
      graph,
      pageId,
      nodeIds: [],
      // A nested draft overlays its parent. Only a whole artboard can be hidden safely.
      replaceId: parent ? undefined : placement.replaceId,
      insertIndex: parent ? undefined : placement.insertIndex,
      html: {
        x: origin.x + (placement.x ?? 0),
        y: origin.y + (placement.y ?? 0),
        // A section written over its placeholder takes the placeholder's width.
        width:
          (placement.replaceId && graph.getNode(placement.replaceId)?.width) ||
          parent?.width ||
          HTML_PAGE_WIDTH,
        fragment,
        inherited: inheritedStyle(graph, placement.parentId),
        onLastElement(rect: Rect) {
          if (!isCurrent(target)) return
          onFocus?.({
            cursor: { x: rect.x + rect.width, y: rect.y + rect.height },
            outline: [rect]
          })
        }
      }
    }
    return {
      show: () => showScenePreview(store, preview),
      dispose: () => hideScenePreview(store, preview)
    }
  }

  const controller = createPreviewController({
    capture,
    isCurrent,
    build,
    buildHTML,
    onIdle: unsubscribe
  })
  return controller
}
