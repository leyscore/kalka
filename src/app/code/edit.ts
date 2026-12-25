import { renderTree } from '@kalka/core/design-jsx'
import { computeAllLayouts } from '@kalka/core/layout'
import { reconcileRenderedLayers, type TreeNode } from '@kalka/design-jsx'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { pointInMiddle } from '@/app/editor/canvas/middle'

import type { CodeLayer } from './layers/links'
import { convertDesignJSXRoots } from './sandbox/convert'
import { evaluateDesignJSX } from './sandbox/evaluate'

/** Changes made on the canvas, by layer. */
export type CanvasEdits = ReadonlyMap<string, Partial<SceneNode>>

/**
 * An edit of the selected layers as Design JSX. Each preview updates the same layers in place,
 * and all of them are one undo step.
 */
export interface CodeEdit {
  /**
   * Draws the code, or throws and leaves the canvas as it was. `onSettle` is called once it is
   * about to change the edited layers, which it then does within the same task.
   */
  preview: (code: string, onSettle: () => void) => Promise<CodeLayer[]>
  /** Whether a layer is one the code describes, or in one, so that a preview draws over it. */
  edits: (id: string) => boolean
  /** Makes canvas edits again that a preview, written before them, drew over. */
  reapply: (edits: CanvasEdits) => void
  /** Undoes everything this edit did to the page, in a single step. */
  reset: () => void
}

/** How far each new layer past the ones the code started from lands from the one before it. */
const CASCADE = 24

let editCount = 0

function holdsLocked(graph: SceneGraph, id: string): boolean {
  const node = graph.getNode(id)
  return !!node && (node.locked || node.childIds.some((childId) => holdsLocked(graph, childId)))
}

/** The selected layers in the order of their parent's children, which they must share. */
function editableSelection({ graph, state }: EditorStore) {
  const selected = [...state.selectedIds]
    .map((id) => graph.getNode(id))
    .filter((node) => node !== undefined)
  if (selected.some(({ id }) => holdsLocked(graph, id)))
    throw new Error('Unlock the selected layers and their contents before editing code.')
  const parentIds = new Set(selected.map(({ parentId }) => parentId ?? state.currentPageId))
  if (parentIds.size > 1) throw new Error('Select layers with the same parent before editing code.')

  const [parentId = state.currentPageId] = parentIds
  const siblings = graph.getNode(parentId)?.childIds ?? []
  const layers = selected
    .map((node) => ({ node, index: siblings.indexOf(node.id) }))
    .sort((a, b) => a.index - b.index)
  return { parentId, layers }
}

/** Starts an edit of the selection, or of new layers when nothing is selected. */
export function startCodeEdit(store: EditorStore): CodeEdit {
  const { parentId, layers } = editableSelection(store)
  const places = layers.map(({ node: { x, y } }) => ({ x, y }))
  const { x, y } = places.at(0) ?? pointInMiddle(store)
  const firstIndex = layers.at(0)?.index ?? -1
  const label = layers.length > 0 ? 'Edit JSX' : 'Insert JSX'
  const coalesceKey = `design-jsx-edit:${++editCount}`

  const current = (selection = [...store.state.selectedIds]) => ({
    page: store.snapshotPage(),
    selection
  })
  type Moment = ReturnType<typeof current>
  const show = ({ page, selection }: Moment) => {
    store.restorePageFromSnapshot(page)
    store.select(selection)
  }

  /** The layers the code describes, which previews update. */
  let rootIds = layers.map(({ node }) => node.id)
  const start = current(rootIds)

  /** Consecutive steps of the edit coalesce into the first one. */
  function record(before: Moment) {
    const after = current([...rootIds])
    store.pushUndoEntry({
      label,
      coalesceKey,
      forward: () => show(after),
      inverse: () => show(before)
    })
  }

  /** Renders the roots as new layers, then moves what they are into the edited ones. */
  async function render(roots: TreeNode[], onSettle: () => void): Promise<CodeLayer[]> {
    const rendered: string[] = []
    const drawn: CodeLayer[] = []
    for (const [index, root] of roots.entries()) {
      const place = places.at(index) ?? { x: x + index * CASCADE, y: y + index * CASCADE }
      const { id } = await renderTree(store.graph, root, {
        parentId,
        // A position written in the code wins; without one, the replaced layer's position is kept.
        x: 'x' in root.props ? undefined : place.x,
        y: 'y' in root.props ? undefined : place.y,
        onNode: ({ source, type }, node) => {
          if (source) drawn.push({ line: source.line, type, nodeId: node.id })
        }
      })
      rendered.push(id)
    }
    onSettle()
    const reconciled = reconcileRenderedLayers(store.graph, { existing: rootIds, rendered })
    if (firstIndex >= 0)
      for (const [index, id] of reconciled.rootIds.entries())
        store.graph.insertChildAt(id, parentId, firstIndex + index)
    rootIds = reconciled.rootIds
    return drawn.map((layer) => ({
      ...layer,
      nodeId: reconciled.ids.get(layer.nodeId) ?? layer.nodeId
    }))
  }

  return {
    edits(id) {
      let node = store.graph.getNode(id)
      while (node && !rootIds.includes(node.id))
        node = node.parentId ? store.graph.getNode(node.parentId) : undefined
      return node !== undefined
    },

    async preview(code, onSettle) {
      const program = await evaluateDesignJSX(code)
      if (!program.ok) throw new Error(program.error)
      const roots = convertDesignJSXRoots(program.roots, program.lineOffsets)
      const before = current()
      try {
        const drawn = await render(roots, onSettle)
        computeAllLayouts(store.graph, store.state.currentPageId)
        if (before.selection.join(',') !== rootIds.join(',')) store.select(rootIds)
        store.requestRender()
        record(before)
        return drawn
      } catch (error) {
        onSettle()
        show(before)
        throw error
      }
    },

    reapply(edits) {
      const present = [...edits].filter(([id]) => store.graph.getNode(id))
      if (present.length === 0) return
      const before = current()
      for (const [id, changes] of present) store.graph.updateNode(id, changes)
      computeAllLayouts(store.graph, store.state.currentPageId)
      store.requestRender()
      record(before)
    },

    reset() {
      const before = current()
      show(start)
      store.pushUndoEntry({
        label: 'Reset JSX',
        forward: () => show(start),
        inverse: () => show(before)
      })
    }
  }
}
