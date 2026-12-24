import type { Editor } from '@kalka/core/editor'
import { drawnLayers, isShownOnCanvas, type SceneNode } from '@kalka/scene-graph'
import { getAxisAlignedWorldBounds } from '@kalka/scene-graph/coordinate'

import { explicitSnapTargets } from '#vue/shared/input/explicit-snap-targets'
import type { ExplicitSnapTarget } from '#vue/shared/input/snap'
import type { SnapTarget } from '#vue/shared/input/snap/align'

/** What is around a layer being dragged that it can land on. */
export interface Surroundings {
  layers: SnapTarget[]
  lines: ExplicitSnapTarget[]
}

function snapTarget(node: SceneNode, editor: Editor): SnapTarget {
  const { x, y, width, height } = getAxisAlignedWorldBounds(node, drawnLayers(editor.graph))
  return { id: node.id, x, y, width, height }
}

/** The visible layers in `parentId` other than the ones that move. */
export function siblingTargets(
  parentId: string,
  editor: Editor,
  moving: ReadonlySet<string>
): SnapTarget[] {
  const targets: SnapTarget[] = []
  for (const sibling of editor.graph.getChildren(parentId)) {
    if (isShownOnCanvas(editor.graph, sibling) && !moving.has(sibling.id))
      targets.push(snapTarget(sibling, editor))
  }
  return targets
}

/**
 * What a layer in `parentId` snaps to, as in Figma: its visible siblings, the frame it is in,
 * whose edges and center catch a layer dragged or resized up to them, and guides.
 */
function lookAround(parentId: string, editor: Editor, moving: ReadonlySet<string>): Surroundings {
  const parent = editor.graph.getNode(parentId)
  const frame = parent && parent.type !== 'CANVAS' ? [snapTarget(parent, editor)] : []
  return {
    layers: [...frame, ...siblingTargets(parentId, editor, moving)],
    lines: explicitSnapTargets(parentId, editor)
  }
}

interface Seen extends Surroundings {
  graph: Editor['graph']
  sceneVersion: number
  parentId: string
}

const seenByDrag = new WeakMap<object, Seen>()

/**
 * The surroundings of a drag, read once rather than on every pointer move: what a drag moves is
 * only previewed, so the rest of the page stays as it was until an edit changes the document.
 */
export function surroundingsOf(
  drag: object,
  parentId: string,
  editor: Editor,
  moving: ReadonlySet<string>
): Surroundings {
  const { graph } = editor
  const { sceneVersion } = editor.state
  const seen = seenByDrag.get(drag)
  if (seen?.graph === graph && seen.sceneVersion === sceneVersion && seen.parentId === parentId)
    return seen
  const surroundings = { graph, sceneVersion, parentId, ...lookAround(parentId, editor, moving) }
  seenByDrag.set(drag, surroundings)
  return surroundings
}
