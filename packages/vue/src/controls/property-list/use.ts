import { range } from 'es-toolkit/math'
import { computed } from 'vue'

import { listBindingsAfterEdit, type Fill, type SceneNode } from '@kalka/scene-graph'

import { useNodeProps } from '#vue/controls/node-props/use'
import { useUndoBatch } from '#vue/controls/undo-batch/use'
import { useEditor } from '#vue/editor/context'
import type {
  PropertyListActions,
  PropertyListItemFor,
  PropertyListKey
} from '#vue/primitives/PropertyList/types.ts'

/** Where each item of an edited list was, or null for a new one. */
type Sources = readonly (number | null)[]

/** The indexes of a list of `length` items once the one at `from` is dropped at `to`. */
function movedOrder(length: number, from: number, to: number): number[] {
  const order = range(length)
  if (!(from in order)) return order
  return order.toSpliced(from, 1).toSpliced(Math.max(0, to), 0, from)
}

/**
 * The fills, strokes or effects of the selected layers, and undoable edits of them. Edits that
 * follow each other on one item, such as a drag, join in one undo step.
 */
export function useEditorPropertyList<K extends PropertyListKey>(propKey: K) {
  type Item = PropertyListItemFor<K>

  const editor = useEditor()
  const { activeNode, isArrayMixed, isMulti, nodes, targetNodes } = useNodeProps()
  const batch = useUndoBatch(editor.undo, editor.beginInteractiveEdit)

  const listOf = (node: SceneNode) => node[propKey] as Item[]
  const isMixed = computed(() => isArrayMixed(propKey))
  const items = computed<Item[]>(() =>
    isMixed.value || !activeNode.value ? [] : listOf(activeNode.value)
  )

  /** Puts another list on a layer, whose items stay where they were. */
  function replace(node: SceneNode, list: Item[], label: string) {
    // Characters selected in the text being edited take a fill change, not the whole layer.
    const styled =
      propKey === 'fills' &&
      editor.styleTextSelection(node.id, { fills: structuredClone(list) as Fill[] })
    if (!styled) editor.updateNodeWithUndo(node.id, { [propKey]: list }, label)
  }

  /** Adds, removes or moves items; the variables bound to them follow in the same undo step. */
  function rearrange(node: SceneNode, sources: Sources, label: string, added?: Item) {
    const current = listOf(node)
    const list = sources.flatMap((source) => {
      if (source !== null) return [current[source]]
      return added ? [structuredClone(added)] : []
    })
    const boundVariables = listBindingsAfterEdit(node.boundVariables, propKey, sources)
    editor.updateNodeWithUndo(node.id, { [propKey]: list, boundVariables }, label)
  }

  /** An edit on its own: one undo step, whatever the number of layers. */
  function step(label: string, edit: (node: SceneNode) => void) {
    batch.flush()
    const targets = targetNodes()
    if (targets.length > 1) editor.undo.runBatch(label, () => targets.forEach(edit))
    else targets.forEach(edit)
  }

  /** An edit that joins the ones just before it when they changed the same item the same way. */
  function stream(kind: 'update' | 'patch', index: number, next: (item: Item) => Item) {
    const targets = targetNodes()
    if (targets.length === 0) return
    const label = `Change ${propKey}`
    const ids = targets.map(({ id }) => id).join(',')
    batch.ensure(`${kind}:${propKey}:${index}:${ids}`, label)
    for (const node of targets) {
      const list = listOf(node)
      if (index in list) replace(node, list.with(index, next(list[index])), label)
    }
  }

  const actions: PropertyListActions<K> = {
    add(item) {
      // Layers with lists of their own all get the new item alone, so they match again.
      const label = isMulti.value ? `Set ${propKey}` : `Add ${propKey}`
      step(label, (node) => {
        const kept = isMulti.value ? [] : range(listOf(node).length)
        rearrange(node, [...kept, null], label, item)
      })
    },
    remove(index) {
      const label = `Remove ${propKey}`
      step(label, (node) => {
        const kept = range(listOf(node).length).filter((at) => at !== index)
        rearrange(node, kept, label)
      })
    },
    reorder(from, to) {
      if (from === to) return batch.flush()
      const label = `Reorder ${propKey}`
      step(label, (node) => rearrange(node, movedOrder(listOf(node).length, from, to), label))
    },
    update: (index, item) => stream('update', index, () => structuredClone(item)),
    patch: (index, changes) =>
      stream('patch', index, (item) => ({ ...item, ...structuredClone(changes) })),
    toggleVisibility(index) {
      const label = `Toggle ${propKey} visibility`
      step(label, ({ id }) => {
        // The layer itself: its copy may not have the last edit yet.
        const live = editor.getNode(id)
        const item = live && listOf(live).at(index)
        if (item)
          replace(live, listOf(live).with(index, { ...item, visible: !item.visible }), label)
      })
    }
  }

  return {
    items,
    isMixed,
    isMulti,
    active: computed(() => nodes.value.length > 0),
    activeNode,
    selectedNodeIds: computed(() => nodes.value.map(({ id }) => id)),
    flush: batch.flush,
    actions
  }
}
