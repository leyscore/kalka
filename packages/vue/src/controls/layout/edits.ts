import type { ComputedRef } from 'vue'

import type { Editor } from '@kalka/core/editor'
import {
  type LayoutAlign,
  type LayoutCounterAlign,
  type LayoutSizing,
  type NumericNodeProperty,
  type SceneNode,
  LayerSizing
} from '@kalka/scene-graph'

import { startSizeEdit, type SizeEdit } from '#vue/controls/layout/size-edit'
import {
  axisSizingChanges,
  LIMITED_AXIS,
  SIZING_AXIS,
  type LayoutAxis,
  type SizeLimitProp
} from '#vue/controls/layout/sizing'
import { trackEdits } from '#vue/controls/layout/tracks'
import { useNodePreview } from '#vue/controls/node-preview/use'

type Changes = Partial<SceneNode>

/**
 * The layout edits of the selected layer; without one they do nothing. A choice is one undo step.
 * A typed or scrubbed number is previewed on the canvas until its field commits or cancels it.
 */
export function useLayoutEdits(editor: Editor, node: ComputedRef<SceneNode | null>) {
  const preview = useNodePreview(editor)
  let sizeEdit: SizeEdit | undefined

  function change(label: string, changes: Changes | ((layer: SceneNode) => Changes)) {
    const layer = node.value
    if (!layer) return
    const patch = typeof changes === 'function' ? changes(layer) : changes
    editor.updateNodeWithUndo(layer.id, patch, label)
  }

  function tryOut(label: string, changes: Changes) {
    if (node.value) preview.update([node.value.id], changes, label)
  }

  function commit() {
    sizeEdit = undefined
    preview.commit()
  }

  function cancelPreview() {
    sizeEdit = undefined
    preview.cancel()
  }

  function updateAxisSize(axis: LayoutAxis, size: number) {
    const layer = node.value
    if (!layer) return
    if (sizeEdit?.layerId !== layer.id) sizeEdit = startSizeEdit(editor, layer)
    preview.update(sizeEdit.ids, sizeEdit.resize(layer, axis, size), `Change ${axis}`)
  }

  function setAxisSizing(axis: LayoutAxis, sizing: LayoutSizing) {
    const layer = node.value
    if (!layer) return
    const label = `Set ${axis} sizing`
    // A parent that hugs this side turns fixed first: it cannot size the layer that fills it.
    const parent =
      sizing === 'FILL'
        ? LayerSizing.filledParent(editor.graph, layer, SIZING_AXIS[axis])
        : undefined
    editor.undo.runBatch(label, () => {
      if (parent) editor.updateNodeWithUndo(parent.id, parent.updates, label)
      change(label, axisSizingChanges(editor.graph, layer, axis, sizing))
    })
  }

  const limitToSize = (verb: 'Add' | 'Set', prop: SizeLimitProp) =>
    change(`${verb} ${prop}`, (layer) => ({ [prop]: Math.round(layer[LIMITED_AXIS[prop]]) }))

  return {
    ...trackEdits(change),
    cancelPreview,
    updateProp: (key: NumericNodeProperty, value: number) =>
      tryOut(`Change ${key}`, { [key]: value }),
    commitProp: (_key: NumericNodeProperty, _value: number, _previous: number) => commit(),
    updateAxisSize,
    commitAxisSize: (_axis: LayoutAxis, _value: number, _previous: number) => commit(),
    setAxisSizing,
    addSizeLimit: (prop: SizeLimitProp) => limitToSize('Add', prop),
    setSizeLimitToCurrent: (prop: SizeLimitProp) => limitToSize('Set', prop),
    removeSizeLimit: (prop: SizeLimitProp) => change(`Remove ${prop}`, { [prop]: null }),
    updateSizeLimit: (prop: SizeLimitProp, value: number) =>
      tryOut(`Change ${prop}`, { [prop]: value }),
    commitSizeLimit: (_prop: SizeLimitProp, _value: number, _previous: number) => commit(),
    setHorizontalPadding: (value: number) =>
      tryOut('Change horizontal padding', { paddingLeft: value, paddingRight: value }),
    commitHorizontalPadding: (_value: number, _previous: number) => commit(),
    setVerticalPadding: (value: number) =>
      tryOut('Change vertical padding', { paddingTop: value, paddingBottom: value }),
    commitVerticalPadding: (_value: number, _previous: number) => commit(),
    setAlignment: (primary: LayoutAlign, counter: LayoutCounterAlign) =>
      change('Change alignment', { primaryAxisAlign: primary, counterAxisAlign: counter }),
    setGapAuto: (auto: boolean) =>
      change(auto ? 'Set gap to auto' : 'Set gap to fixed', {
        primaryAxisAlign: auto ? 'SPACE_BETWEEN' : 'MIN'
      }),
    setLayoutDirection: (layoutDirection: SceneNode['layoutDirection']) =>
      change('Change layout direction', { layoutDirection })
  }
}
