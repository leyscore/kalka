import { SceneGraph } from '@kalka/scene-graph'
import { UndoManager } from '@kalka/scene-graph/undo'

import { createGuideOverlayState } from '#core/canvas/guides/types'
import { prefetchFigmaSchema } from '#core/clipboard'
import { IS_BROWSER } from '#core/constants'
import {
  getPageColor,
  hasStoredBackground,
  setDefaultPageBackground
} from '#core/figma-api/page-backgrounds'
import { iconify } from '#core/icons'
import { releaseFigPopulationWorker } from '#core/kiwi/fig/population/client'
import { releaseOriginalFigArchive } from '#core/kiwi/fig/session/original-archive'
import { createLayoutRunner } from '#core/layout/mutations'
import { fontManager } from '#core/text/fonts'
import { registerProjectFont, registerProjectFonts } from '#core/text/project-fonts/register'
import { fontResolver } from '#core/text/resolver'

import { createComponentSyncScheduler } from './component-sync'
import { createGraphEventSubscription } from './graph-events'
import { createGraphReadActions } from './graph-reads'
import { createSelectionJournal } from './history/selection'
import { createStyleJournal } from './history/style-journal'
import { createWrittenCodeJournal } from './history/written/code'
import { createResponsiveSync } from './responsive-sync'
import { createEditorActions } from './session/actions'
import { createCanvases } from './session/canvases'
import { createEditorSignals } from './session/signals'
import { createDefaultEditorState } from './state'
import { createPendingTextLayout } from './text/pending-layout'
import type { EditorContext, EditorOptions, ExternalTextEditor, TextCaretControl } from './types'

export { createDefaultEditorState } from './state'

/** The size of the window, or of a small one where there is none. */
const windowSize = () =>
  IS_BROWSER
    ? { width: window.innerWidth, height: window.innerHeight }
    : { width: 800, height: 600 }

/** An editor of a document: its state, the canvases that show it, and every command on it. */
export function createEditor(options: EditorOptions = {}) {
  const { graph: document = new SceneGraph() } = options
  // A document's own fonts draw its text before any the computer has.
  registerProjectFonts(document)
  void prefetchFigmaSchema()

  const state = options.state ?? createDefaultEditorState(document.getPages()[0].id)
  const { isInteractiveEditing, forgetInteractiveEdits, ...signals } = createEditorSignals(state)
  const { emitEditorEvent, onEditorEvent, requestRender } = signals

  // Each adds what it noted during an edit to the undo step the edit records.
  const journals = [createStyleJournal(), createSelectionJournal(), createWrittenCodeJournal()]
  const undo = new UndoManager({
    onChange: () => emitEditorEvent('history:changed'),
    onRecord: (step) => journals.reduce((entry, journal) => journal.onRecord(entry), step)
  })

  const getGraph = () => ctx.graph
  const { runLayoutForNode, runMutationWithLayout } = createLayoutRunner(getGraph)
  const pendingText = createPendingTextLayout({ getGraph, runLayoutForNode, requestRender })
  const canvases = createCanvases(pendingText.measure)
  let externalTextEditor: ExternalTextEditor | null = null

  const { subscribeToGraph, unsubscribeFromGraph } = createGraphEventSubscription({
    getGraph,
    getRenderers: canvases.all,
    ...createComponentSyncScheduler(getGraph, requestRender),
    responsive: createResponsiveSync({
      getGraph,
      isReplaying: () => undo.isReplaying,
      requestRender
    }),
    requestRender,
    emitEditorEvent
  })

  const ctx: EditorContext = {
    ...signals,
    graph: document,
    state,
    undo,
    loadFont: options.loadFont ?? fontManager.loadFont.bind(fontManager),
    getViewportSize: options.getViewportSize ?? windowSize,
    icons: options.icons ?? iconify,
    resolveFigmaClipboardImages: options.resolveFigmaClipboardImages ?? null,
    getCk: canvases.canvasKit,
    getRenderer: canvases.current,
    getTextEditor: canvases.textEditor,
    getExternalTextEditor: () => externalTextEditor,
    runLayoutForNode,
    runMutationWithLayout,
    subscribeToGraph
  }

  const stopFollowingFonts = fontResolver.subscribe((event, snapshot) => {
    if (event === 'settled') pendingText.relayoutReady(canvases.current())
    emitEditorEvent('font:resolution-changed', event, snapshot)
  })
  // A font the document now carries draws its text at once, and text that fell back redraws.
  onEditorEvent('fonts:changed', (family) => {
    const font = ctx.graph.fonts.get(family)
    if (font) registerProjectFont(font)
    fontResolver.reset()
    for (const renderer of canvases.all()) renderer.invalidateAllPictures()
    requestRender()
  })

  if (!options.skipInitialGraphSetup) {
    subscribeToGraph()
    // A new document's first page takes Figma's background for the interface theme the app gives;
    // a page that already has one keeps it.
    const theme = options.state?.theme
    const [firstPage] = document.getPages()
    if (theme && !hasStoredBackground(firstPage)) {
      setDefaultPageBackground(document, firstPage, theme)
      state.pageColor = getPageColor(firstPage)
    }
  }
  for (const journal of journals) journal.bind(ctx)
  const actions = createEditorActions(ctx)

  /** Opens another document in this editor, on its first page. */
  function replaceGraph(graph: SceneGraph) {
    actions.cancelNodePreviews()
    undo.discardBatches()
    ctx.graph = graph
    registerProjectFonts(graph)
    pendingText.clear()
    subscribeToGraph()
    const { currentPageId: leftId } = state
    const pageId = graph.getPages().at(0)?.id ?? graph.rootId
    state.currentPageId = pageId
    signals.setSelectedIds(new Set())
    // What was drawn over the layers of the other document goes with it.
    Object.assign(state, {
      hoveredNodeId: null,
      dropTargetId: null,
      layoutInsertIndicator: null,
      transforming: false,
      measurementMode: 'off',
      snapGuides: [],
      guides: createGuideOverlayState()
    } satisfies Partial<typeof state>)
    actions.clearPageViewports()
    emitEditorEvent('graph:replaced', graph)
    if (pageId !== leftId) emitEditorEvent('page:changed', pageId, leftId)
    requestRender()
  }

  return {
    undo,
    state,
    runLayoutForNode,
    runMutationWithLayout,
    subscribeToGraph,
    onEditorEvent,
    requestRender,
    requestRepaint: signals.requestRepaint,
    requestRefresh: signals.requestRefresh,
    beginInteractiveEdit: signals.beginInteractiveEdit,
    isInteractiveEditing,
    setNavigationPhase: signals.setNavigationPhase,
    ...createGraphReadActions(getGraph),
    ...actions,

    get graph() {
      return ctx.graph
    },
    get renderer() {
      return canvases.current()
    },
    get canvasRenderers() {
      return [...canvases.all()]
    },
    get textEditor() {
      return canvases.textEditor()
    },
    /** What pointer input moves while editing text: the external editor if one is installed. */
    get textCaret(): TextCaretControl | null {
      return externalTextEditor ?? canvases.textEditor()
    },
    /** Installs an editor that edits text in place instead of the canvas text engine. */
    setExternalTextEditor(editor: ExternalTextEditor | null) {
      if (externalTextEditor && state.editingTextId) actions.commitTextEdit()
      externalTextEditor = editor
    },

    setCanvasKit: canvases.add,
    removeCanvasRenderer: canvases.remove,
    replaceGraph,
    dispose() {
      canvases.stopMeasuring()
      actions.cancelNodePreviews()
      forgetInteractiveEdits()
      stopFollowingFonts()
      unsubscribeFromGraph()
    },
    /** Frees what reading the document's file left in memory. */
    releaseGraphResources() {
      releaseFigPopulationWorker(ctx.graph)
      releaseOriginalFigArchive(ctx.graph)
    }
  }
}

export type Editor = ReturnType<typeof createEditor>
