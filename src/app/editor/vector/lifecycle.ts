import type { Editor } from '@kalka/core/editor'
import { computeAccurateBounds, regenerateFillGeometry } from '@kalka/core/vector'
import {
  cloneVectorNetwork,
  slotScope,
  transformVectorNetwork,
  vectorNetworksEqual,
  type SceneNode,
  type VectorNetwork
} from '@kalka/scene-graph'
import { getNodeLocalMatrix, getWorldMatrix } from '@kalka/scene-graph/coordinate'
import Matrix from '@kalka/scene-graph/matrix'

import type { NodeEditState, VectorEditState } from './types'

type VectorLayer = SceneNode & { vectorNetwork: VectorNetwork }

/** What a session keeps of the layer as it is now, to compare with and to put back. */
function original(editor: Editor, node: VectorLayer) {
  const { x, y, width, height, vectorNetwork } = node
  return {
    origNetwork: cloneVectorNetwork(vectorNetwork),
    origBounds: { x, y, width, height },
    origAbsNetwork: transformVectorNetwork(getWorldMatrix(node, editor.graph), vectorNetwork)
  }
}

/** The layer's box and geometry for a network drawn in its own coordinates. */
function fitted(node: SceneNode, network: VectorNetwork): Partial<SceneNode> {
  const { x, y, width, height } = computeAccurateBounds(network)
  const vectorNetwork: VectorNetwork = {
    ...network,
    vertices: network.vertices.map((vertex) => ({ ...vertex, x: vertex.x - x, y: vertex.y - y }))
  }
  // A layer turns and flips around its middle: the new box goes where the old one puts the
  // middle of the new shape, so that what did not change stays in place.
  const middle = Matrix.mapPoint(getNodeLocalMatrix(node), { x: x + width / 2, y: y + height / 2 })
  return {
    x: middle.x - width / 2,
    y: middle.y - height / 2,
    width,
    height,
    vectorNetwork,
    // Fills and strokes draw from these outlines while they exist: fills get theirs from the new
    // shape, and strokes go back to following the path.
    fillGeometry: regenerateFillGeometry(vectorNetwork, node.fillGeometry),
    strokeGeometry: []
  }
}

/** Opening a vector layer's path, writing it back to the layer, and leaving it. */
export function createVectorEditLifecycle(editor: Editor, state: VectorEditState) {
  // The graph is read from the editor each time: opening a file gives the editor another one.
  function vectorLayer(id: string): VectorLayer | null {
    const node = editor.graph.getNode(id)
    return node?.type === 'VECTOR' && node.vectorNetwork ? (node as VectorLayer) : null
  }

  function close() {
    state.nodeEditState = null
    state.snapGuides = []
    editor.requestRender()
  }

  // A path whose layer is gone, by undo, a script, or another document, has nothing to edit.
  editor.onEditorEvent('node:deleted', (id) => {
    if (state.nodeEditState?.nodeId === id) close()
  })
  editor.onEditorEvent('graph:replaced', () => {
    if (state.nodeEditState) close()
  })

  function commitNodeEditChanges(session: NodeEditState) {
    const node = editor.graph.getNode(session.nodeId)
    if (node?.type !== 'VECTOR' || vectorNetworksEqual(session, session.origAbsNetwork)) return
    const toLayer = Matrix.invert(getWorldMatrix(node, editor.graph))
    if (!toLayer) return
    const changes = fitted(node, transformVectorNetwork(toLayer, session))
    editor.updateNodeWithUndo(node.id, changes, 'Edit vector')
    const committed = vectorLayer(node.id)
    if (committed) Object.assign(session, original(editor, committed))
    editor.requestRender()
  }

  function enterNodeEditMode(nodeId: string) {
    const node = vectorLayer(nodeId)
    if (!node) return
    // A vector inside an instance draws its component's path, so Figma does not open it.
    if (node.parentId && slotScope(editor.graph, node.parentId).kind === 'locked') return

    const kept = original(editor, node)
    state.snapGuides = []
    state.nodeEditState = {
      nodeId,
      ...kept,
      ...cloneVectorNetwork(kept.origAbsNetwork),
      history: [],
      future: [],
      selectedVertexIndices: new Set(),
      selectedHandles: new Set(),
      draggedHandleInfo: null,
      hoveredHandleInfo: null
    }
    editor.select([nodeId])
    editor.requestRender()
  }

  /** Leaves the path, with its changes kept on the layer or taken back. */
  function exitNodeEditMode(commit: boolean) {
    const session = state.nodeEditState
    if (!session) return
    if (commit) commitNodeEditChanges(session)
    else if (editor.graph.getNode(session.nodeId)?.type === 'VECTOR') {
      const vectorNetwork = cloneVectorNetwork(session.origNetwork)
      editor.graph.updateNode(session.nodeId, { ...session.origBounds, vectorNetwork })
    }
    close()
  }

  return {
    getNodeEditState: () => state.nodeEditState,
    commitNodeEditChanges,
    enterNodeEditMode,
    exitNodeEditMode
  }
}
