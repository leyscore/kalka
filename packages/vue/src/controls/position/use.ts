import { computed } from 'vue'

import {
  panelPosition,
  panelPositionChange,
  panelRotation,
  panelRotationChange
} from '@kalka/core/geometry'
import type { NumericNodeProperty, SceneNode } from '@kalka/scene-graph'

import { MIXED, useNodeProps, type MixedValue } from '#vue/controls/node-props/use'
import { usePropScrub } from '#vue/controls/prop-scrub/use'
import { useEditor } from '#vue/editor/context'

/**
 * The fields that read as Figma's panel shows them, not as the layer stores them: the place of the
 * turned layer's box in its frame, and its counterclockwise angle.
 */
type PlacementField = 'x' | 'y' | 'rotation'

/**
 * Where the selected layers are, how large and how turned, with MIXED where they differ, and what
 * moves, sizes, turns, flips and aligns them together.
 */
export function usePosition() {
  const editor = useEditor()
  const { nodes, node, active, isMulti, prop } = useNodeProps()
  const ids = computed(() => nodes.value.map(({ id }) => id))
  const scrub = usePropScrub(editor)

  /** The angle in whole degrees, and the place to a hundredth of a pixel. */
  function placement(layer: SceneNode, field: PlacementField): number {
    if (field === 'rotation') return Math.round(panelRotation(layer, editor.graph))
    return Math.round(panelPosition(layer, editor.graph)[field] * 100) / 100
  }

  /** The value every selected layer shows, or MIXED when they differ. */
  const panelProp = (field: PlacementField) =>
    computed<MixedValue<number>>(() => {
      const first = nodes.value.at(0)
      if (!first) return 0
      const value = placement(first, field)
      return nodes.value.every((layer) => placement(layer, field) === value) ? value : MIXED
    })
  const ownPlacement = (field: PlacementField) =>
    computed(() => (node.value ? placement(node.value, field) : 0))
  const ownSize = (side: 'width' | 'height') => computed(() => node.value?.[side] ?? 0)

  /** A typed place or angle moves or turns each layer by its own amount, about its center. */
  function updateProp(key: NumericNodeProperty, value: number) {
    const { graph } = editor
    if (key === 'rotation')
      scrub.updateEach(nodes.value, key, (layer) => panelRotationChange(layer, graph, value))
    else if (key === 'x' || key === 'y')
      scrub.updateEach(nodes.value, key, (layer) => panelPositionChange(layer, graph, key, value))
    else scrub.updateProp(nodes.value, key, value)
  }

  function inAutoLayout({ parentId }: SceneNode): boolean {
    const parent = parentId ? editor.graph.getNode(parentId) : undefined
    return parent !== undefined && parent.type !== 'CANVAS' && parent.layoutMode !== 'NONE'
  }
  const everyLayer = (test: (layer: SceneNode) => boolean) =>
    computed(() => nodes.value.length > 0 && nodes.value.every(test))

  // Figma's Absolute position: a layer in an auto layout frame can leave its flow and be
  // placed freely, pinned by its constraints.
  const canPositionAbsolutely = everyLayer(inAutoLayout)
  const absolute = everyLayer((layer) => layer.layoutPositioning === 'ABSOLUTE')

  /**
   * Takes the layers out of their auto layout flow where they are on the canvas, or puts them
   * back at their place in it; the others reflow. One undo step.
   */
  function toggleAbsolute() {
    if (!canPositionAbsolutely.value) return
    const leaving = !absolute.value
    const layoutPositioning: SceneNode['layoutPositioning'] = leaving ? 'ABSOLUTE' : 'AUTO'
    const label = leaving ? 'Absolute position' : 'Auto layout position'
    editor.undo.runBatch(label, () => {
      for (const { id, x, y, layoutPositioning: current } of nodes.value) {
        if (current === layoutPositioning) continue
        // The place its frame gave it is where it stays once out of the flow.
        const changes = leaving ? { layoutPositioning, x, y } : { layoutPositioning }
        editor.updateNodeWithUndo(id, changes, label)
      }
    })
  }

  return {
    editor,
    nodes,
    node,
    active,
    isMulti,
    prop,
    panelProp,
    ids,
    x: ownPlacement('x'),
    y: ownPlacement('y'),
    width: ownSize('width'),
    height: ownSize('height'),
    rotation: ownPlacement('rotation'),
    updateProp,
    commitProp: (key: NumericNodeProperty, value: number, previous: number) =>
      scrub.commitProp(nodes.value, key, value, previous),
    cancelProp: (key: NumericNodeProperty) => scrub.cancelProp(nodes.value, key),
    align: (axis: 'horizontal' | 'vertical', place: 'min' | 'center' | 'max') =>
      editor.alignNodes(ids.value, axis, place),
    flip: (axis: 'horizontal' | 'vertical') => editor.flipNodes(ids.value, axis),
    rotate: (degrees: number) => editor.rotateNodes(ids.value, degrees),
    canPositionAbsolutely,
    absolute,
    toggleAbsolute
  }
}
