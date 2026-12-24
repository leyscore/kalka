import { clamp, pick } from 'es-toolkit'

import {
  styleDetachmentChanges,
  findInstanceAncestor,
  cloneInstanceOverrideState,
  recordInstanceOverride,
  type SceneNode
} from '@kalka/scene-graph'

import { reconcileVariableLayouts } from '#core/layout/variables'

import { applyBoundVisibilityEdit, bindsVisibility } from './components/authoring/visibility-edit'
import { createLayoutModeActions } from './layout-mode'
import { runMovedLayout } from './moved-layout'
import { createNodePreviewActions } from './node-preview'
import { createNudgeActions } from './nudge'
import { recordWithGroupFit } from './structure/group-bounds'
import { textAutoResizeChanges } from './text/auto-resize'
import { pathTextEditChanges } from './text/path-edit'
import type { EditorContext } from './types'
import { createVariableBindingActions } from './variable-bindings'
import { loadBoundFontFamilies } from './variable-fonts'

/** The opacity digits typed on the canvas give, as in Figma: 5 is 50 %, 05 is 5 % and 0 is 100 %. */
export function opacityFromBuffer(digits: string): number {
  if (digits === '0' || !/^\d+$/.test(digits)) return 1
  const percent = digits.length === 1 ? Number(digits) * 10 : Number(digits)
  return Math.min(percent, 100) / 100
}

export function createNodeActions(ctx: EditorContext) {
  const layoutModeActions = createLayoutModeActions(ctx)
  const nudgeActions = createNudgeActions(ctx)
  const variableBindingActions = createVariableBindingActions(ctx)

  function runChangedLayout(id: string, changes: Partial<SceneNode>) {
    // Its children may read variables in the mode set here.
    if (changes.variableModes)
      loadBoundFontFamilies(ctx, reconcileVariableLayouts(ctx.graph, { subtrees: [id] }))
    const isMove = Object.keys(changes).every((field) => field === 'x' || field === 'y')
    if (isMove) runMovedLayout(ctx, id)
    else ctx.runLayoutForNode(id)
  }

  /** The changes and what goes with them: a text's size, a path's glyphs, a style that no longer holds. */
  function withConsequences(node: SceneNode, changes: Partial<SceneNode>): Partial<SceneNode> {
    return styleDetachmentChanges(node, {
      ...changes,
      ...textAutoResizeChanges(node, changes),
      // Last: resizing a text drops its glyphs, and a text on a path has just got new ones.
      ...pathTextEditChanges(node, changes)
    })
  }

  /** Writes fields of a layer, as the instance's own when it is in one, and lays it out. */
  function writeEdit(id: string, fields: Partial<SceneNode>) {
    ctx.graph.updateNode(id, fields)
    recordInstanceOverride(ctx.graph, id, Object.keys(fields))
    runChangedLayout(id, fields)
  }

  function updateNode(id: string, changes: Partial<SceneNode>) {
    const node = ctx.graph.getNode(id)
    if (node) writeEdit(id, withConsequences(node, changes))
  }

  function updateNodeWithUndo(id: string, changes: Partial<SceneNode>, label = 'Update') {
    const node = ctx.graph.getNode(id)
    if (!node) return
    const record = () => recordEdit(node, changes, label)
    const { visible } = changes
    if (visible === undefined || !bindsVisibility(node))
      return recordWithGroupFit(ctx, id, label, Object.keys(changes), record)
    // A layer a boolean property shows or hides sets the property too, in the same undo step.
    // It takes the value even where the layer already shows it, so the two agree.
    ctx.undo.runBatch(label, () => {
      record()
      applyBoundVisibilityEdit(ctx, id, visible)
    })
  }

  function recordEdit(node: SceneNode, changes: Partial<SceneNode>, label: string) {
    const { id } = node
    const after = withConsequences(node, changes)
    // The graph may let CSS written as is give way to the fields (`styleAfterFieldChanges`).
    const touched = [...Object.keys(after), 'style'] as (keyof SceneNode)[]
    const before: Partial<SceneNode> = pick(node, touched)
    const instance = findInstanceAncestor(ctx.graph, id)
    const overrides = instance && cloneInstanceOverrideState(instance.instanceOverrides)
    writeEdit(id, after)
    ctx.undo.push({
      label,
      forward: () => writeEdit(id, after),
      inverse: () => {
        ctx.graph.updateNode(id, before)
        if (instance && overrides)
          ctx.graph.updateNode(instance.id, {
            instanceOverrides: cloneInstanceOverrideState(overrides)
          })
        runChangedLayout(id, after)
      }
    })
    ctx.requestRender()
  }

  /** Gives every selected layer the opacity, as one undo step. */
  function setOpacity(value: number, coalesceKey?: string) {
    if (!Number.isFinite(value)) return
    const opacity = clamp(value, 0, 1)
    const changed = [...ctx.state.selectedIds].filter((id) => {
      const node = ctx.graph.getNode(id)
      return node && node.opacity !== opacity
    })
    if (changed.length === 0) return
    const label = 'Set opacity'
    ctx.undo.runBatch(
      label,
      () => {
        for (const id of changed) updateNodeWithUndo(id, { opacity }, label)
      },
      coalesceKey
    )
  }

  /**
   * Sets the mode a layer and the layers inside it use for one collection, as Figma's "Change
   * variable mode" does; `undefined` goes back to the mode it inherits. One undo step for the whole
   * selection.
   */
  function setNodeVariableMode(ids: string[], collectionId: string, modeId: string | undefined) {
    const collection = ctx.graph.variableCollections.get(collectionId)
    if (!collection) return
    if (modeId !== undefined && !collection.modes.some((mode) => mode.modeId === modeId)) return
    const changed = ids.flatMap((id) => {
      const node = ctx.graph.getNode(id)
      return node && node.variableModes[collectionId] !== modeId ? [node] : []
    })
    if (changed.length === 0) return
    ctx.undo.runBatch('Change variable mode', () => {
      for (const node of changed) {
        const { [collectionId]: _previous, ...rest } = node.variableModes
        const variableModes = modeId === undefined ? rest : { ...rest, [collectionId]: modeId }
        updateNodeWithUndo(node.id, { variableModes }, 'Change variable mode')
      }
    })
  }

  return {
    updateNode,
    ...createNodePreviewActions(ctx, updateNode),
    updateNodeWithUndo,
    setOpacity,
    setNodeVariableMode,
    ...layoutModeActions,
    ...variableBindingActions,
    ...nudgeActions
  }
}
