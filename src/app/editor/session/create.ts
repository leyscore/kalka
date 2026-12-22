import { tryOnScopeDispose } from '@vueuse/core'
import { computed, onScopeDispose, shallowReactive } from 'vue'

import { createEditor, type Editor } from '@kalka/core/editor'
import { BUILTIN_IO_FORMATS, IORegistry } from '@kalka/core/io'
import { SceneGraph } from '@kalka/scene-graph'
import { createSelectedNodeState } from '@kalka/vue'

import { createDocumentExportActions } from '@/app/document/export'
import { createDocumentIOActions } from '@/app/document/io'
import { createLayerFlash } from '@/app/editor/canvas/flash'
import { viewportCanvasCenter, viewportScreenCenter } from '@/app/editor/canvas/middle'
import { resolveFigmaClipboardImages } from '@/app/editor/clipboard/figma-images'
import { createInAppClipboard } from '@/app/editor/clipboard/in-app'
import { bindClipboardNotifications } from '@/app/editor/clipboard/notifications'
import { createDesignCheck } from '@/app/editor/design-check/create'
import { loadFont } from '@/app/editor/fonts'
import { useRecentPages } from '@/app/editor/pages/recent'
import { createPageSwitch } from '@/app/editor/pages/switch'
import { createCanvasPanes } from '@/app/editor/panes'
import { createPenActions } from '@/app/editor/pen'
import { createEditorPreparationController } from '@/app/editor/preparation/controller'
import { createVectorEditActions } from '@/app/editor/vector'
import { createDeferred } from '@/app/runtime/deferred'
import { IS_BROWSER, IS_TAURI } from '@/constants'

import { createStoreCanvasKit } from './canvaskit'
import { startPackingIdleNodes } from './idle-nodes'
import { inScopeOfItsOwn } from './scope'
import { createAppEditorState, type AppEditorState } from './state'
import { followWrittenHTMLSetting } from './written-html'

/** Keeps the document's color space in the state, which the interface can follow. */
function followColorSpace(editor: Editor, state: AppEditorState): void {
  const read = () => {
    state.documentColorSpace = editor.graph.documentColorSpace
  }
  read()
  tryOnScopeDispose(editor.onEditorEvent('document:color-space-changed', read))
  tryOnScopeDispose(editor.onEditorEvent('graph:replaced', read))
}

/** The selected layers and the tree of all of them, for the panels to follow. */
function followLayers(editor: Editor, state: AppEditorState) {
  const { nodes: selectedNodes, dispose } = createSelectedNodeState(editor)
  onScopeDispose(dispose)
  return {
    selectedNodes,
    /** The selected layer, when it is the only one. */
    selectedNode: computed(() => {
      const [first, ...others] = selectedNodes.value
      return others.length === 0 ? first : undefined
    }),
    layerTree: computed(() => {
      void state.sceneVersion
      return editor.getLayerTree()
    })
  }
}

/** What the editor replaces while it runs, so a store looks it up each time. */
const REPLACED = ['graph', 'renderer', 'canvasRenderers', 'textEditor', 'textCaret'] as const

function lookUpReplaced<Store extends object>(store: Store, editor: Editor): Store {
  for (const member of REPLACED)
    Object.defineProperty(store, member, { enumerable: true, get: () => editor[member] })
  return store
}

/**
 * An open document: the editor that changes it, and all that the app does with it. A new document
 * is empty unless it is given its layers.
 */
function buildEditorStore(layers?: SceneGraph) {
  const graph = layers ?? new SceneGraph()
  const state = shallowReactive(createAppEditorState(graph.getPages()[0].id))
  /** The size of the canvas, once it is there to be measured. */
  const canvasSize = { width: 0, height: 0 }
  const windowSize = () =>
    IS_BROWSER
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1920, height: 1080 }
  const editor = createEditor({
    graph,
    state,
    loadFont,
    // The web app is not allowed to fetch from Figma.
    resolveFigmaClipboardImages: IS_TAURI ? resolveFigmaClipboardImages : undefined,
    skipInitialGraphSetup: layers !== undefined,
    getViewportSize: () =>
      canvasSize.width > 0 && canvasSize.height > 0 ? canvasSize : windowSize()
  })
  if (layers) editor.subscribeToGraph()
  bindClipboardNotifications(editor)
  followColorSpace(editor, state)

  const canvasReady = createDeferred<undefined>()
  const canvasKit = createStoreCanvasKit()
  const preparationController = createEditorPreparationController(state)
  const { disposeDocumentIO, ...documentIO } = createDocumentIOActions({
    editor,
    state,
    viewportSize: canvasSize,
    preparationController
  })
  const designCheck = createDesignCheck(editor, state)
  followWrittenHTMLSetting()
  const stopPackingIdleNodes = startPackingIdleNodes(() => editor.graph)

  const store = lookUpReplaced(
    {
      ...editor,
      state,
      ...followLayers(editor, state),
      recentPages: useRecentPages(editor),
      preparationController,
      switchPage: createPageSwitch(editor, preparationController),
      ...createCanvasPanes(state),

      ...canvasKit.methods,
      canvasReady: canvasReady.promise,
      markCanvasReady: () => canvasReady.resolve(undefined),
      viewportCanvasCenter,
      viewportScreenCenter,
      flashNodes: createLayerFlash(editor),

      ...createPenActions(editor, state),
      ...createVectorEditActions(editor, state),
      ...createInAppClipboard(editor),
      designCheck,

      ...documentIO,
      ...createDocumentExportActions(editor, { io: new IORegistry(BUILTIN_IO_FORMATS) })
    },
    editor
  )
  canvasKit.attach(store, editor)

  onScopeDispose(() => {
    stopPackingIdleNodes()
    editor.releaseGraphResources()
    for (const part of [canvasKit, designCheck, editor]) part.dispose()
    editor.clearPageViewports()
    disposeDocumentIO()
    preparationController.dispose()
  })
  return store
}

export const createEditorStore = inScopeOfItsOwn(buildEditorStore)

export type EditorStore = ReturnType<typeof createEditorStore>
