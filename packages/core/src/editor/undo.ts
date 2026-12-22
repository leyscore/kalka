import { isEqual } from 'es-toolkit'
import { pick } from 'es-toolkit/object'

import type { CSSDeclarations, SceneNode } from '@kalka/scene-graph'
import type { Rect, Vector } from '@kalka/scene-graph/primitives'
import { createResizeSnapshot, type ResizeSnapshot } from '@kalka/scene-graph/resize'
import type { UndoEntry } from '@kalka/scene-graph/undo'

import { assertNodeEditable } from './capabilities'
import {
  captureDocumentChange as startDocumentChange,
  restoreDocumentChange as applyDocumentChangeToEditor,
  withoutLayerFields,
  type DocumentChange
} from './history/document-change'

/** What typing changes on a text layer: its text, its style runs, and the size it grows to. */
const TEXT_EDIT_FIELDS: ReadonlySet<PropertyKey> = new Set([
  'text',
  'styleRuns',
  'derivedTextGlyphs',
  'width',
  'height'
])
import { placeInTree, putInTree, type TreePlace } from './history/place'
import { collectNodePositions, pushPositionUndo } from './history/position'
import {
  restorePageFromSnapshot as restorePageSnapshot,
  snapshotPage as createPageSnapshot,
  type PageSnapshot
} from './history/snapshot'
import { restoreSubtree, snapshotSubtree } from './history/subtree'
import { recordWithGroupFit } from './structure/group-bounds'
import { textAutoResizeChanges } from './text/auto-resize'
import type { EditorContext } from './types'

/** Where a moved layer was, or ends up; its CSS when the move recorded it. */
export interface MoveOriginal extends TreePlace {
  x: number
  y: number
  style?: CSSDeclarations
}

function movedTo({ x, y, style }: MoveOriginal): Partial<SceneNode> {
  // A copy: the move's record may come from reactive state, which cannot be cloned.
  return style ? { x, y, style: { ...style } } : { x, y }
}

/** Puts layers where a move recorded them: parent, place in its stack, position and CSS. */
function moveToRecorded(ctx: EditorContext, records: ReadonlyMap<string, MoveOriginal>) {
  // Lowest first, so those below a layer are back when its own place is counted.
  const lowestFirst = [...records].toSorted(([, a], [, b]) => (a.index ?? 0) - (b.index ?? 0))
  for (const [id, record] of lowestFirst) {
    putInTree(ctx, id, record)
    ctx.graph.updateNode(id, movedTo(record))
    ctx.runLayoutForNode(id)
  }
}

type ResizeOriginal = Rect &
  Partial<
    Pick<
      SceneNode,
      | 'vectorNetwork'
      | 'fillGeometry'
      | 'strokeGeometry'
      | 'derivedTextGlyphs'
      | 'strokes'
      | 'textPathData'
      | 'textPathBox'
      | 'style'
    >
  >

/**
 * Records root subtrees that were just created: redo re-creates any that are missing and selects
 * them, undo deletes them and restores the previous selection.
 */
export function pushCreatedSubtreesUndo(
  ctx: EditorContext,
  label: string,
  rootIds: string[],
  previousSelection: Set<string>
) {
  const snapshots = new Map<string, SceneNode>()
  for (const id of rootIds) {
    const subtree = snapshotSubtree(ctx.graph, id)
    for (const [nodeId, snapshot] of subtree) snapshots.set(nodeId, snapshot)
  }
  const nextSelection = new Set(rootIds)

  ctx.undo.push({
    label,
    forward: () => {
      for (const id of rootIds) {
        if (ctx.graph.getNode(id)) continue
        const snapshot = snapshots.get(id)
        if (!snapshot) continue
        restoreSubtree(ctx.graph, snapshot, snapshot.parentId ?? ctx.state.currentPageId, snapshots)
        ctx.runLayoutForNode(id)
      }
      ctx.setSelectedIds(new Set(nextSelection))
    },
    inverse: () => {
      for (const id of rootIds.toReversed()) ctx.graph.deleteNode(id)
      ctx.setSelectedIds(new Set(previousSelection))
    }
  })
}

export function createUndoActions(ctx: EditorContext) {
  function commitMove(originals: Map<string, Vector>) {
    for (const id of originals.keys()) assertNodeEditable(ctx.graph, id)
    pushPositionUndo(ctx, 'Move', originals, collectNodePositions(ctx, originals.keys()))
  }

  /** `style` is the layer's CSS before the move, which the move may have let give way. */
  function commitMoveWithReparent(originals: Map<string, MoveOriginal>) {
    for (const id of originals.keys()) assertNodeEditable(ctx.graph, id)
    const finals = new Map<string, MoveOriginal>()
    for (const [id] of originals) {
      const n = ctx.graph.getNode(id)
      if (n)
        finals.set(id, {
          x: n.x,
          y: n.y,
          ...placeInTree(ctx, n),
          style: { ...n.style }
        })
    }
    ctx.undo.push({
      label: 'Move',
      forward: () => moveToRecorded(ctx, finals),
      inverse: () => moveToRecorded(ctx, originals)
    })
  }

  function commitDuplicateMove(rootIds: string[], previousSelection: Set<string>) {
    pushCreatedSubtreesUndo(ctx, 'Duplicate', rootIds, previousSelection)
  }

  function commitResize(nodeId: string, original: ResizeOriginal) {
    assertNodeEditable(ctx.graph, nodeId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    // Snapshot full geometry when the inverse payload carries any of it
    // (vector/path-text resize); plain rect-only resize stays lightweight.
    const hasGeometry =
      'vectorNetwork' in original ||
      'fillGeometry' in original ||
      'strokeGeometry' in original ||
      'derivedTextGlyphs' in original ||
      'strokes' in original ||
      'textPathData' in original ||
      'textPathBox' in original
    const final: ResizeOriginal = hasGeometry
      ? createResizeSnapshot(node)
      : { x: node.x, y: node.y, width: node.width, height: node.height, style: { ...node.style } }
    recordWithGroupFit(ctx, nodeId, 'Resize', ['width', 'height'], () =>
      pushResize(nodeId, original, final)
    )
  }

  function pushResize(nodeId: string, original: ResizeOriginal, final: ResizeOriginal) {
    ctx.undo.push({
      label: 'Resize',
      forward: () => {
        assertNodeEditable(ctx.graph, nodeId)
        // Geometric replay — keep the raw Figma payload (see commitResizePreview).
        ctx.graph.preserveSourceMetadataDuring(() => ctx.graph.updateNode(nodeId, final))
        ctx.runLayoutForNode(nodeId)
      },
      inverse: () => {
        assertNodeEditable(ctx.graph, nodeId)
        ctx.graph.preserveSourceMetadataDuring(() => ctx.graph.updateNode(nodeId, original))
        ctx.runLayoutForNode(nodeId)
      }
    })
  }

  function commitGroupResize(
    nodeId: string,
    origRect: Rect & Partial<Pick<SceneNode, 'style'>>,
    origChildren: Map<string, ResizeSnapshot>
  ) {
    assertNodeEditable(ctx.graph, nodeId)
    for (const childId of origChildren.keys()) assertNodeEditable(ctx.graph, childId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const finalRect = {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      style: { ...node.style }
    }
    const finalChildren = new Map<string, ResizeSnapshot>()
    for (const [childId] of origChildren) {
      const child = ctx.graph.getNode(childId)
      if (child) finalChildren.set(childId, createResizeSnapshot(child))
    }
    ctx.undo.push({
      label: 'Resize',
      forward: () => {
        assertNodeEditable(ctx.graph, nodeId)
        for (const childId of finalChildren.keys()) assertNodeEditable(ctx.graph, childId)
        // Geometric replay — keep the raw Figma payload (see commitResizePreview).
        ctx.graph.preserveSourceMetadataDuring(() => {
          ctx.graph.updateNode(nodeId, finalRect)
          for (const [childId, final] of finalChildren) ctx.graph.updateNode(childId, final)
        })
        ctx.runLayoutForNode(nodeId)
      },
      inverse: () => {
        assertNodeEditable(ctx.graph, nodeId)
        for (const childId of origChildren.keys()) assertNodeEditable(ctx.graph, childId)
        ctx.graph.preserveSourceMetadataDuring(() => {
          ctx.graph.updateNode(nodeId, origRect)
          for (const [childId, orig] of origChildren) ctx.graph.updateNode(childId, orig)
        })
        ctx.runLayoutForNode(nodeId)
      }
    })
  }

  function commitRotation(nodeId: string, origRotation: number) {
    assertNodeEditable(ctx.graph, nodeId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const finalRotation = node.rotation
    // A turned layer takes another place in its auto layout parent and another box in its group.
    const rotate = (rotation: number) => {
      ctx.graph.updateNode(nodeId, { rotation })
      ctx.runLayoutForNode(nodeId)
    }
    recordWithGroupFit(ctx, nodeId, 'Rotate', ['rotation'], () =>
      ctx.undo.push({
        label: 'Rotate',
        forward: () => rotate(finalRotation),
        inverse: () => rotate(origRotation)
      })
    )
  }

  function commitNodeUpdate(nodeId: string, previous: Partial<SceneNode>, label = 'Update') {
    assertNodeEditable(ctx.graph, nodeId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const restoredPrevious = { ...previous, ...textAutoResizeChanges(node, previous) }
    const current = pick(
      node,
      Object.keys(restoredPrevious) as (keyof SceneNode)[]
    ) as Partial<SceneNode>
    if (isEqual(current, restoredPrevious)) return
    ctx.undo.push({
      label,
      forward: () => {
        ctx.graph.updateNode(nodeId, current)
        ctx.runLayoutForNode(nodeId)
      },
      inverse: () => {
        ctx.graph.updateNode(nodeId, restoredPrevious)
        ctx.runLayoutForNode(nodeId)
      }
    })
  }

  function undoAction(validateEnteredContainer: () => void) {
    ctx.undo.undo()
    validateEnteredContainer()
    ctx.requestRender()
  }

  function redoAction(validateEnteredContainer: () => void) {
    ctx.undo.redo()
    validateEnteredContainer()
    ctx.requestRender()
  }

  function snapshotPage(pageId = ctx.state.currentPageId): PageSnapshot {
    return createPageSnapshot(ctx.graph, pageId)
  }

  function restorePageFromSnapshot(snapshot: PageSnapshot) {
    restorePageSnapshot(ctx, snapshot)
  }

  /**
   * Starts recording an edit made from a page, wherever in the document it lands; the returned
   * function ends it with what changed.
   */
  function captureDocumentChange(pageId = ctx.state.currentPageId): () => DocumentChange {
    const finish = startDocumentChange(ctx.graph, pageId)
    // A person may edit while an agent's call awaits; those edits are steps of their own.
    const following = ctx.undo.followSteps()
    const record = () => {
      const steps = following.stop()
      if (!steps?.length) return finish()
      // Their changes are taken out of the recording, so undoing it keeps them.
      ctx.undo.replaySteps(steps, 'inverse')
      try {
        return finish()
      } finally {
        ctx.undo.replaySteps(steps, 'forward')
      }
    }
    return () => {
      const change = record()
      // Text being typed is recorded as its own step when the edit ends.
      const typing = ctx.state.editingTextId
      return typing ? withoutLayerFields(change, typing, TEXT_EDIT_FIELDS) : change
    }
  }

  function restoreDocumentChange(change: DocumentChange, side: 'before' | 'after') {
    applyDocumentChangeToEditor(ctx, change, side)
  }

  function pushUndoEntry(entry: UndoEntry) {
    ctx.undo.push(entry)
  }

  /** Records an agent's edit as its own step, even while the user is in the middle of one. */
  function pushUndoStep(entry: UndoEntry) {
    ctx.undo.pushStep(entry)
  }

  return {
    commitMove,
    commitMoveWithReparent,
    commitDuplicateMove,
    commitResize,
    commitGroupResize,
    commitRotation,
    commitNodeUpdate,
    undoAction,
    redoAction,
    snapshotPage,
    restorePageFromSnapshot,
    captureDocumentChange,
    restoreDocumentChange,
    pushUndoEntry,
    pushUndoStep
  }
}
