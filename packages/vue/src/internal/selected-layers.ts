import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'

/**
 * The selected layers as the graph holds them, to look through and let go: they change in place.
 * `getSelectedNodes` copies them all first, which a panel asked for with each change of the
 * scene, for every layer of a page of thousands.
 */
export function* selectedLayers(editor: Editor): Generator<Readonly<SceneNode>, undefined> {
  for (const id of editor.state.selectedIds) {
    const layer = editor.graph.getNode(id)
    if (layer) yield layer
  }
}

type Selected = Readonly<SceneNode> | undefined

/** The first two selected layers, however many are selected: enough to tell one from several. */
export function firstTwoSelected(editor: Editor): [Selected, Selected] {
  const layers = selectedLayers(editor)
  return [layers.next().value, layers.next().value]
}

/** Whether there is a selection and every layer of it passes. */
export function everySelected(
  editor: Editor,
  test: (layer: Readonly<SceneNode>) => boolean
): boolean {
  let hasLayers = false
  for (const layer of selectedLayers(editor)) {
    if (!test(layer)) return false
    hasLayers = true
  }
  return hasLayers
}

/** Whether a selected layer passes. */
export function someSelected(
  editor: Editor,
  test: (layer: Readonly<SceneNode>) => boolean
): boolean {
  for (const layer of selectedLayers(editor)) if (test(layer)) return true
  return false
}
