import { executeAtomicTool } from '@kalka/core/editor'
import {
  dropOwnStyles,
  editCSSClass,
  moveStylesToClass,
  pageClassValues,
  setHTMLElement
} from '@kalka/core/tools'
import {
  classOverrides,
  cssClassKind,
  findCSSClass,
  type HTMLSource,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import type { EditorStore } from '@/app/editor/active-store'
import { editPage } from '@/app/editor/page-states/edit'

/** Class edits reach many layers at once; each runs as one undo step, as agents' edits do. */
const UNDO_LABEL = 'Classes'

/** Gives a layer its class names: new ones bring their look, unknown ones become classes. */
export function setLayerClasses(store: EditorStore, id: string, classes: string[]): void {
  executeAtomicTool(
    store,
    makeFigmaFromStore(store),
    setHTMLElement,
    { id, classes },
    {
      label: UNDO_LABEL
    }
  )
}

/**
 * How many values a layer has of its own over those of its classes. None for one whose classes
 * nothing says the look of, as in a page without its code: there is then no class to change.
 */
export function ownClassValues({ graph }: EditorStore, layer: SceneNode): number {
  if (hasDocumentClass(graph, layer)) return classOverrides(graph, layer).length
  return pageClassValues(graph, layer)?.own ?? 0
}

function hasDocumentClass(graph: SceneGraph, { type, htmlClasses }: SceneNode): boolean {
  const kind = cssClassKind({ type })
  return htmlClasses.some((name) => findCSSClass(graph, name)?.kind === kind)
}

/** Changes the element of a layer in the code of its page; null for a layer without either. */
function editElement(
  store: EditorStore,
  id: string,
  label: string,
  change: (source: HTMLSource, element: number) => boolean
): Promise<boolean> | null {
  const layer = store.graph.getNode(id)
  if (!layer || hasDocumentClass(store.graph, layer)) return null
  const target = pageClassValues(store.graph, layer)?.target
  if (!target) return null
  return editPage(
    store,
    target,
    label,
    (source) => (change(source, target.element) ? undefined : 'misread'),
    () => false
  )
}

/**
 * Makes the layer's own values part of its class, for every layer with that class. False when the
 * code of its page does not let it.
 */
export async function updateClassFromLayer(store: EditorStore, id: string): Promise<boolean> {
  const edited = editElement(store, id, 'Update class', moveStylesToClass)
  if (edited) return edited
  executeAtomicTool(
    store,
    makeFigmaFromStore(store),
    editCSSClass,
    { action: 'update_from_layer', id },
    { label: UNDO_LABEL }
  )
  return true
}

/** Drops the layer's own values for what its classes give; false when its page does not let it. */
export async function resetLayerToClasses(store: EditorStore, id: string): Promise<boolean> {
  const edited = editElement(store, id, 'Reset to class', dropOwnStyles)
  if (edited) return edited
  executeAtomicTool(
    store,
    makeFigmaFromStore(store),
    editCSSClass,
    { action: 'reset_layer', id },
    { label: UNDO_LABEL }
  )
  return true
}
