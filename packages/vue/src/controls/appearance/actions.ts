import { clamp } from 'es-toolkit/math'

import type { Editor } from '@kalka/core/editor'
import type { BlendMode, SceneNode } from '@kalka/scene-graph'

import { cornersDiffer, cornersReadAsOne } from '#vue/controls/appearance/corners'
import type { AppearanceSelection } from '#vue/controls/appearance/state'
import type { CornerGeometryKey } from '#vue/controls/appearance/types'
import { useHoverPreview } from '#vue/controls/node-preview/hover'
import { cornerRadiiOf, eachCorner, uniformRadii, type CornerRadii } from '#vue/shared/corners'

/** Edits of the selection's look. Each is one undo step, whatever the number of layers. */
export function createAppearanceActions({
  editor,
  expandedCornerNodeId,
  isMulti,
  node,
  nodes
}: AppearanceSelection & { editor: Editor }) {
  const hoverBlendMode = useHoverPreview(editor, 'Preview blend mode')
  /** What the layers had before a drag, for its undo step. */
  const cornersBefore = new Map<CornerGeometryKey, Map<string, number>>()
  const radiusBefore = new Map<string, CornerRadii>()

  function targets(): SceneNode[] {
    if (isMulti.value) return nodes.value
    return node.value ? [node.value] : []
  }

  /** The layers themselves: a copy may not have the last edit, or a cancelled preview, yet. */
  function liveTargets(): SceneNode[] {
    return targets().flatMap(({ id }) => editor.getNode(id) ?? [])
  }

  function change(
    layers: SceneNode[],
    label: string,
    changes: (layer: SceneNode) => Partial<SceneNode>
  ) {
    if (layers.length === 0) return
    editor.undo.runBatch(label, () => {
      for (const layer of layers) editor.updateNodeWithUndo(layer.id, changes(layer), label)
    })
  }

  function setBlendMode(blendMode: BlendMode) {
    const others = liveTargets().filter((layer) => layer.blendMode !== blendMode)
    change(others, 'Change blend mode', () => ({ blendMode }))
  }

  /** Shows a blend mode on the selection while it is hovered in the list; `null` takes it away. */
  function previewBlendMode(blendMode: BlendMode | null) {
    const ids = targets().map(({ id }) => id)
    hoverBlendMode(ids, blendMode === null ? null : { blendMode })
  }

  /** Hides layers that all show, and shows them all otherwise. */
  function toggleVisibility() {
    const layers = liveTargets()
    const visible = !layers.every((layer) => layer.visible)
    change(layers, 'Toggle visibility', () => ({ visible }))
  }

  function toggleIndependentCorners() {
    const single = isMulti.value ? null : node.value
    if (single && expandedCornerNodeId && cornersReadAsOne(single)) {
      // Showing the four fields is enough: storing separate corners would detach the variable.
      expandedCornerNodeId.value = expandedCornerNodeId.value === single.id ? null : single.id
      return
    }
    const layers = targets()
    if (layers.every((layer) => layer.independentCorners || cornersDiffer(layer))) {
      change(layers, 'Uniform corner radius', (layer) => uniformRadii(layer.topLeftRadius))
      return
    }
    const uniform = layers.filter((layer) => !layer.independentCorners)
    change(uniform, 'Independent corner radii', (layer) => ({
      independentCorners: true,
      ...eachCorner(() => layer.cornerRadius)
    }))
  }

  function updateCornerProp(key: CornerGeometryKey, value: number) {
    const before = cornersBefore.get(key) ?? new Map<string, number>()
    cornersBefore.set(key, before)
    const next = key === 'cornerSmoothing' ? clamp(value, 0, 1) : value
    for (const layer of targets()) {
      if (!before.has(layer.id)) before.set(layer.id, layer[key])
      editor.updateNode(layer.id, { [key]: next })
    }
  }

  function commitCornerProp(key: CornerGeometryKey, _value: number, previous: number) {
    const before = cornersBefore.get(key)
    cornersBefore.delete(key)
    const label = `Change ${key}`
    editor.undo.runBatch(label, () => {
      for (const { id } of targets())
        editor.commitNodeUpdate(id, { [key]: before?.get(id) ?? previous }, label)
    })
  }

  function updateUniformRadius(radius: number) {
    for (const layer of targets()) {
      const before = radiusBefore.get(layer.id) ?? cornerRadiiOf(layer)
      const shown = before.independentCorners ? before.topLeftRadius : before.cornerRadius
      if (radius === shown) {
        // Back where the drag began, so the layer keeps the corners it had.
        radiusBefore.delete(layer.id)
        editor.updateNode(layer.id, before)
      } else {
        radiusBefore.set(layer.id, before)
        editor.updateNode(layer.id, uniformRadii(radius))
      }
    }
  }

  function commitUniformRadius() {
    const label = 'Change corner radius'
    editor.undo.runBatch(label, () => {
      for (const [id, before] of radiusBefore) editor.commitNodeUpdate(id, before, label)
    })
    radiusBefore.clear()
  }

  return {
    setBlendMode,
    previewBlendMode,
    toggleVisibility,
    toggleIndependentCorners,
    updateCornerProp,
    commitCornerProp,
    updateUniformRadius,
    commitUniformRadius
  }
}
