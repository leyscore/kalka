import { createsComponentCycle, slotPropertyId, type SceneNode } from '@kalka/scene-graph'

import type { LayerHandle } from './layer'
import type { FigmaNodeProxy } from './proxy'
import { prepareSlotCopy, prepareSlotMove, prepareSlotRemoval } from './slots'
import { containerTransform, setContainerTransform } from './transform'

/** Every node below a layer, each before those it holds, found as the caller asks for them. */
export function* nodesBelow({ scene, id, host }: LayerHandle): Generator<FigmaNodeProxy> {
  // The nodes whose siblings are still to visit, so that the depth of a document costs no stack.
  const levels = [scene.getChildren(id).values()]
  for (let level = levels.at(-1); level; level = levels.at(-1)) {
    const next = level.next()
    if (next.done) {
      levels.pop()
      continue
    }
    yield host.wrapNode(next.value.id)
    levels.push(scene.getChildren(next.value.id).values())
  }
}

/**
 * Moves `child` into `parent` as Figma does: it keeps its transform into its container, so its
 * `x`, `y`, and rotation stay and it moves with its new parent, and the groups it left and joined
 * refit. `method` is what refusals name.
 */
export function moveInto(
  parent: LayerHandle,
  child: LayerHandle,
  method: 'appendChild' | 'insertChild'
): void {
  const { scene } = parent
  parent.requireEditable()
  child.requireEditable()
  if (createsComponentCycle(scene, child.id, parent.id)) {
    throw new Error(`in ${method}: Cannot move node. Reparenting would create a component cycle`)
  }
  prepareSlotMove(scene, { child: child.id, into: parent.id, by: method })

  const moved = scene.getNode(child.id)
  if (!moved) return
  const left = moved.parentId
  const place = containerTransform(moved, scene)
  scene.reparentNode(child.id, parent.id)
  setContainerTransform(scene, moved, place)
  parent.refitGroups(left)
  parent.refitGroups(parent.id)
}

/**
 * A copy of a layer and all it holds, next to it, or on the current page when it is one an
 * instance takes from its component.
 */
export function duplicate(layer: LayerHandle): SceneNode {
  layer.requireEditable()
  const { scene, id, node, host } = layer
  const copy = scene.cloneTree(id, prepareSlotCopy(scene, node, host.currentPageId))
  if (!copy) throw new Error(`Failed to clone node ${id}`)
  // A slot's copy is a plain frame: the slot binding belongs to the original alone.
  if (slotPropertyId(copy)) {
    const kept = copy.componentPropertyReferences.filter(({ field }) => field !== 'SLOT_CONTENT')
    scene.updateNode(copy.id, { componentPropertyReferences: kept })
  }
  return copy
}

export function removeLayer(layer: LayerHandle): void {
  layer.requireEditable()
  prepareSlotRemoval(layer.scene, layer.id)
  const { parentId } = layer.node
  layer.scene.deleteNode(layer.id)
  layer.refitGroups(parentId)
}
