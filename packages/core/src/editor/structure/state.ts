import { findInstanceAncestor, type SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import {
  applyBoundVisibilityEdit,
  bindsVisibility
} from '#core/editor/components/authoring/visibility-edit'
import { recordOverrideSteps } from '#core/editor/components/override-steps'
import type { EditorContext } from '#core/editor/types'

/** What each switch of a layer is called in the history, by what it is turned to. */
const LABELS = {
  visible: { true: 'Show layer', false: 'Hide layer' },
  locked: { true: 'Lock layer', false: 'Unlock layer' }
}

/** Showing, hiding, locking and unlocking layers. */
export function createStructureStateActions(ctx: EditorContext) {
  /** Turns a layer's switch on or off as one step, which an instance remembers as its own. */
  function turn(layer: SceneNode, field: keyof typeof LABELS, on: boolean) {
    const { id, parentId } = layer
    const override = recordOverrideSteps(ctx.graph, id, field)
    const write = (value: boolean) => {
      ctx.graph.updateNode(id, { [field]: value })
      // Auto layout closes the gap a hidden layer leaves; a lock moves nothing.
      if (field === 'visible' && parentId) ctx.runLayoutForNode(parentId)
    }
    write(on)
    const step = (remember: () => void, value: boolean) => () => {
      remember()
      write(value)
    }
    ctx.undo.push({
      label: LABELS[field][`${on}`],
      forward: step(override.forward, on),
      inverse: step(override.inverse, !on)
    })
  }

  /** Shows or hides a layer; one a boolean property drives sets the property, as in Figma. */
  function show(layer: SceneNode, visible: boolean) {
    // The property takes the value even where the layer already shows it, so the two agree.
    const property = bindsVisibility(layer) && findInstanceAncestor(ctx.graph, layer.id)
    if (property && applyBoundVisibilityEdit(ctx, layer.id, visible)) return
    if (layer.visible !== visible) turn(layer, 'visible', visible)
  }

  /** The layers with these ids; throws, before anything changes, if one cannot be edited. */
  function editable(ids: Iterable<string>): SceneNode[] {
    const all = [...ids]
    for (const id of all) assertNodeEditable(ctx.graph, id)
    return all.flatMap((id) => ctx.graph.getNode(id) ?? [])
  }

  function flipVisibility(ids: Iterable<string>) {
    // Each layer takes the opposite of what it showed before any of them changed: layers a
    // property drives together would otherwise toggle it back and forth.
    const wanted = editable(ids).map((layer) => ({ id: layer.id, visible: !layer.visible }))
    for (const { id, visible } of wanted) {
      const layer = ctx.graph.getNode(id)
      if (layer) show(layer, visible)
    }
  }

  function flipLock(ids: Iterable<string>) {
    for (const layer of editable(ids)) turn(layer, 'locked', !layer.locked)
  }

  const onSelection = (label: string, flip: (ids: Iterable<string>) => void) => () => {
    ctx.undo.runBatch(label, () => flip(ctx.state.selectedIds))
  }

  return {
    toggleNodeVisibility: (id: string) => flipVisibility([id]),
    toggleNodeLock: (id: string) => flipLock([id]),
    toggleVisibility: onSelection('Show/hide', flipVisibility),
    toggleLock: onSelection('Lock/unlock', flipLock)
  }
}
