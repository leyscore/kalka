import { computed } from 'vue'

import type { Editor } from '@kalka/core/editor'
import type { IORegistry } from '@kalka/core/io'
import { createSelectedNodeState } from '@kalka/vue'

import { createDocumentExportActions } from '@/app/document/export'
import { createDocumentIOActions } from '@/app/document/io'
import type { ViewportSize } from '@/app/document/io/viewport'
import { createDesignCheck } from '@/app/editor/design-check/session'
import { createFlashActions } from '@/app/editor/flash'
import { createMobileClipboardActions } from '@/app/editor/mobile-clipboard'
import { createPenActions } from '@/app/editor/pen'
import type { EditorPreparationController } from '@/app/editor/preparation/controller'
import { createProfilerActions } from '@/app/editor/profiler'
import { startPackingIdleNodes } from '@/app/editor/session/idle-nodes'
import type { AppEditorState } from '@/app/editor/session/types'
import { followWrittenHTMLSetting } from '@/app/editor/session/written-html'
import { createVectorEditActions } from '@/app/editor/vector'

export function defineEditorStoreAccessors(store: object, editor: Editor) {
  Object.defineProperties(store, {
    graph: {
      enumerable: true,
      get: () => editor.graph
    },
    renderer: {
      enumerable: true,
      get: () => editor.renderer
    },
    canvasRenderers: {
      enumerable: true,
      get: () => editor.canvasRenderers
    },
    textEditor: {
      enumerable: true,
      get: () => editor.textEditor
    },
    textCaret: {
      enumerable: true,
      get: () => editor.textCaret
    }
  })
}

export function createEditorComputedRefs(editor: Editor, state: AppEditorState) {
  const { nodes: selectedNodes, dispose: disposeSelection } = createSelectedNodeState(editor)

  const selectedNode = computed(() =>
    selectedNodes.value.length === 1 ? selectedNodes.value[0] : undefined
  )

  const layerTree = computed(() => {
    void state.sceneVersion
    return editor.getLayerTree()
  })

  return { selectedNodes, selectedNode, layerTree, disposeSelection }
}

export function createEditorStoreModules(
  editor: Editor,
  state: AppEditorState,
  io: IORegistry,
  viewportSize: ViewportSize,
  preparationController: EditorPreparationController
) {
  const flash = createFlashActions(editor, state)
  const pen = createPenActions(editor, state)
  const vectorEdit = createVectorEditActions(editor, state)
  const { disposeDocumentIO, ...documentActions } = createDocumentIOActions(
    editor,
    state,
    viewportSize,
    preparationController
  )
  const documentExport = createDocumentExportActions(editor, state, io)
  const mobileClipboard = createMobileClipboardActions(editor)
  const profiler = createProfilerActions()
  const designCheck = createDesignCheck(editor, state)
  followWrittenHTMLSetting()
  const stopPackingIdleNodes = startPackingIdleNodes(() => editor.graph)

  return {
    ...flash,
    ...pen,
    ...vectorEdit,
    ...documentActions,
    designCheck,
    dispose: () => {
      designCheck.dispose()
      stopPackingIdleNodes()
      editor.releaseGraphResources()
      editor.dispose()
      editor.clearPageViewports()
      disposeDocumentIO()
      preparationController.dispose()
    },
    ...documentExport,
    ...mobileClipboard,
    ...profiler
  }
}
