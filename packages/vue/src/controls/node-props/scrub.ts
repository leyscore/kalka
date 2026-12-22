import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

type FieldValue = number | string

/**
 * A field scrubbed on every selected layer: `updateProp` shows each value, `commitProp` records
 * the change from what each layer had before the first one.
 */
export function createFieldScrub(editor: Editor) {
  /** What the layers of a multiple selection had, by field and layer. */
  const before = new Map<string, Map<string, FieldValue>>()

  function updateProp(key: string, value: FieldValue) {
    const nodes = editor.getSelectedNodes()
    const originals = before.get(key) ?? new Map<string, FieldValue>()
    if (nodes.length > 1) before.set(key, originals)
    for (const node of nodes) {
      const current = node[key as keyof SceneNode] as FieldValue
      if (nodes.length > 1 && !originals.has(node.id)) originals.set(node.id, current)
      editor.updateNode(node.id, { [key]: value })
    }
  }

  function commitProp(key: string, _value: FieldValue, previous: FieldValue) {
    const nodes = editor.getSelectedNodes()
    const originals = nodes.length > 1 ? before.get(key) : undefined
    for (const { id } of nodes)
      editor.commitNodeUpdate(id, { [key]: originals?.get(id) ?? previous }, `Change ${key}`)
    if (nodes.length > 1) before.clear()
  }

  return { updateProp, commitProp }
}
