import { noop } from '@vueuse/core'
import { sumBy } from 'es-toolkit/math'
import { watch } from 'vue'

import {
  frameSheet,
  HTML_PAGE_WIDTH,
  inheritedTextStyle,
  resolveRenderPlacement,
  stageJSXPreview
} from '@kalka/core/design-jsx'
import type { JSXPreviewNode } from '@kalka/design-jsx'
import { previewHTML } from '@kalka/dom-css/import'
import type { SceneGraph } from '@kalka/scene-graph'
import type { Rect } from '@kalka/scene-graph/primitives'

import {
  getActiveEditorStoreOrNull,
  useActiveEditorStoreRef,
  type EditorStore
} from '@/app/editor/active-store'
import { loadFont } from '@/app/editor/fonts'
import { hideScenePreview, showScenePreview } from '@/app/presence/canvas-scene'

import { createPreviewController } from './controller'
import { previewFocus, trailingCorner, type PreviewFocus } from './focus'
import { draftCSS, draftFontFaces } from './fonts'

interface PreviewTarget {
  graph: SceneGraph
  pageId: string
}

/** A larger draft waits for the real layers. */
const MAX_ELEMENTS = 500

/** Edits, including an earlier call committing, restage JSX drafts on the new document. */
const DOCUMENT_EDITS = [
  'node:created',
  'nodes:loaded',
  'node:updated',
  'node:deleted',
  'node:reparented',
  'node:reordered'
] as const

function countElements(node: JSXPreviewNode | string): number {
  return typeof node === 'string' ? 0 : 1 + sumBy(node.children, countElements)
}

/** Loads the faces drafts ask for, each once; a loaded face reaches the preview's frame. */
function createDraftFonts() {
  const requested = new Set<string>()
  return (draft: DocumentFragment) => {
    for (const { family, style } of draftFontFaces(draftCSS(draft))) {
      const face = `${family}\0${style}`
      if (requested.has(face)) continue
      requested.add(face)
      // A face that cannot load leaves the fallback; the committed layers report it.
      loadFont(family, style).catch(noop)
    }
  }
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
  /** Several previewers can draw in one document, such as a room's peers' agents. */
  const previewer = crypto.randomUUID()
  const loadDraftFonts = createDraftFonts()
  /** Set while a draft is open, to follow the document it is drawn over. */
  let stopFollowing: (() => void) | null = null

  const isShown = () => !activeTabOnly || getActiveEditorStoreOrNull() === store

  function isCurrent({ graph, pageId: draftPage }: PreviewTarget): boolean {
    return isShown() && store.graph === graph && graph.getNode(draftPage)?.type === 'CANVAS'
  }

  function follow(): () => void {
    const stops = [
      store.onEditorEvent('graph:replaced', () => controller.clear()),
      ...DOCUMENT_EDITS.map((edit) => store.onEditorEvent(edit, () => controller.invalidate()))
    ]
    if (activeTabOnly) {
      const leave = (active: EditorStore | null | undefined) => {
        if (active !== store) controller.clear()
      }
      stops.push(watch(useActiveEditorStoreRef(), leave, { flush: 'sync' }))
    }
    return () => {
      for (const stop of stops) stop()
    }
  }

  const controller = createPreviewController<PreviewTarget>({
    capture() {
      if (!isShown()) return null
      stopFollowing ??= follow()
      return { graph: store.graph, pageId: pageId() }
    },
    isCurrent,
    onIdle() {
      stopFollowing?.()
      stopFollowing = null
    },

    /** The staged layers as DOM over the DOM scene, under one key per call so updates redraw in place. */
    async build(target, tree, input, signal, callId) {
      if (countElements(tree) > MAX_ELEMENTS) return null
      const staged = await stageJSXPreview(target.graph, tree, input, target.pageId, signal)
      if (!staged) return null
      const { graph, nodeIds, replaceId, insertIndex } = staged
      const focus = previewFocus(staged)
      const key = `${previewer}:${callId}`
      const preview = { key, graph, pageId: target.pageId, nodeIds, replaceId, insertIndex }
      return {
        show() {
          showScenePreview(store, preview)
          if (focus) onFocus?.(focus)
        },
        dispose: () => hideScenePreview(store, preview)
      }
    },

    buildHTML(target, input, callId) {
      const { graph, pageId: draftPage } = target
      const placement = resolveRenderPlacement(graph, input, draftPage)
      if (placement.pageId !== draftPage) return null
      const sheet = frameSheet(graph, placement.parentId)
      const fragment = previewHTML(document, `<style>${sheet}</style>${input.html}`)
      if (!fragment) return null
      loadDraftFonts(fragment)
      const parent =
        placement.parentId === draftPage ? undefined : graph.getNode(placement.parentId)
      // A section written over its placeholder takes the placeholder's width.
      const replaced = placement.replaceId ? graph.getNode(placement.replaceId) : undefined
      const origin = parent ? graph.getAbsolutePosition(parent.id) : { x: 0, y: 0 }
      const preview = {
        key: `${previewer}:${callId}`,
        graph,
        pageId: draftPage,
        nodeIds: [],
        // A nested draft overlays its parent. Only a whole artboard can be hidden safely.
        replaceId: parent ? undefined : placement.replaceId,
        insertIndex: parent ? undefined : placement.insertIndex,
        html: {
          x: origin.x + (placement.x ?? 0),
          y: origin.y + (placement.y ?? 0),
          width: replaced?.width || parent?.width || HTML_PAGE_WIDTH,
          fragment,
          inherited: inheritedTextStyle(graph, placement.parentId),
          onLastElement(rect: Rect) {
            if (isCurrent(target)) onFocus?.({ cursor: trailingCorner(rect), outline: [rect] })
          }
        }
      }
      return {
        show: () => showScenePreview(store, preview),
        dispose: () => hideScenePreview(store, preview)
      }
    }
  })
  return controller
}
