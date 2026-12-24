import type { Editor } from '@kalka/core/editor'
import { cloneVectorNetwork, type VectorNetwork } from '@kalka/scene-graph'

import type { NodeEditState, VectorEditState } from './types'

/** What a step makes of the path: its next shape, and the points selected in it. */
export interface PathStep {
  network: VectorNetwork
  selected?: Iterable<number>
}

/** Draws a copy of the network as the path being edited. */
export function showNetwork(session: NodeEditState, network: VectorNetwork): void {
  Object.assign(session, cloneVectorNetwork(network))
}

/**
 * Keeps the shape for undo, before it changes. Redo stays: a press alone changes nothing, and
 * undo and redo drop what no longer applies once the shape differs.
 */
export function rememberShape(session: NodeEditState): void {
  session.history.push(cloneVectorNetwork(session))
}

export function selectPoints(session: NodeEditState, points: Iterable<number> = []): void {
  session.selectedVertexIndices = new Set(points)
  session.selectedHandles = new Set()
}

/**
 * Runs one undo step on the open path. `change` gets a copy of its shape, free to alter, and
 * gives the next one, or null when there is nothing to do. Says whether the path changed.
 */
export function createPathStep(editor: Editor, state: VectorEditState) {
  return (change: (shape: VectorNetwork, session: NodeEditState) => PathStep | null): boolean => {
    const session = state.nodeEditState
    const step = session && change(cloneVectorNetwork(session), session)
    if (!step) return false
    rememberShape(session)
    showNetwork(session, step.network)
    selectPoints(session, step.selected)
    editor.requestRender()
    return true
  }
}
