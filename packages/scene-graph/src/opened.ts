import type { SceneGraph } from './index'
import type { Rect, Size } from './primitives'

/**
 * What the canvas shows open while someone works in it, although its page starts with it closed:
 * the answer in a `<details>`, a `<dialog>`. Neither the document nor its code says so.
 */
export interface OpenedElements {
  /** The layers of the elements shown open. */
  owners: ReadonlySet<string>
  /** The layers that only show because of it, which are hidden ones. */
  layers: ReadonlySet<string>
}

const NONE: OpenedElements = { owners: new Set(), layers: new Set() }

const opened = new WeakMap<SceneGraph, OpenedElements>()

export function openedElements(graph: SceneGraph): OpenedElements {
  return opened.get(graph) ?? NONE
}

export function setOpenedElements(graph: SceneGraph, elements: OpenedElements): void {
  if (elements.owners.size === 0) opened.delete(graph)
  else opened.set(graph, elements)
}

/** Whether the canvas draws a layer that nothing around it hides. */
export function isShownOnCanvas(
  graph: SceneGraph,
  { id, visible }: { id: string; visible: boolean }
): boolean {
  return visible || openedElements(graph).layers.has(id)
}

type Boxes = ReadonlyMap<string, Partial<Rect> & Size>

const closed = new WeakMap<SceneGraph, Map<string, Boxes>>()

/**
 * Keeps where the layers of an artboard are with everything closed again, while something in it
 * is shown open. Null once nothing is.
 */
export function setClosedBoxes(graph: SceneGraph, artboardId: string, boxes: Boxes | null): void {
  const artboards = closed.get(graph) ?? new Map<string, Boxes>()
  if (boxes) closed.set(graph, artboards.set(artboardId, boxes))
  else if (artboards.delete(artboardId) && artboards.size === 0) closed.delete(graph)
}

/** Where layers are once what the canvas shows open closes, as a save has them. */
export function closedBoxes(graph: SceneGraph): Boxes {
  return new Map([...(closed.get(graph)?.values() ?? [])].flatMap((boxes) => [...boxes]))
}
