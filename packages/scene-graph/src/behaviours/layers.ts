import type { SceneGraph } from '../index'
import { instanceMainComponent } from '../instances/main-component'
import type { SceneNode } from '../types'
import { behaviourOwner, readBehaviour } from './model'

/** Whether a layer is a working control: an instance whose main component, or its set, behaves. */
export function hasBehaviour(graph: SceneGraph, node: SceneNode): boolean {
  // An instance inside another one may name the instance it was copied from.
  const main = node.type === 'INSTANCE' ? instanceMainComponent(graph, node) : undefined
  const owner = main && behaviourOwner(graph, main)
  return owner ? readBehaviour(owner) !== null : false
}

/** A name with the two signs that mean something in a path escaped, and the escape sign itself. */
function escapedName({ name }: SceneNode): string {
  return name.replace(/[%/#]/g, encodeURIComponent)
}

/** One step of a path: a layer's name, and its rank when layers beside it share that name. */
function stepTo(graph: SceneGraph, layer: SceneNode): string {
  const siblings = layer.parentId ? graph.getChildren(layer.parentId) : []
  const namesakes = siblings.filter(({ name }) => name === layer.name).map(({ id }) => id)
  const rank = namesakes.length > 1 ? `#${namesakes.indexOf(layer.id)}` : ''
  return escapedName(layer) + rank
}

/**
 * How to reach a layer from a root by the names on the way. Unlike an id, the path outlives a
 * change of variant, which builds an instance's layers again, so controls keep their DOM.
 */
export function layerPath(graph: SceneGraph, rootId: string, nodeId: string): string {
  const steps: string[] = []
  // Broken files can hold parents in a circle: `closest` gets out of it.
  graph.closest(nodeId, (layer) => {
    if (layer.id !== rootId) steps.push(stepTo(graph, layer))
    return layer.id === rootId
  })
  return steps.reverse().join('/')
}

/** The layer that `layerPath` gave this path to. */
export function findLayerByPath(
  graph: SceneGraph,
  rootId: string,
  path: string
): SceneNode | undefined {
  const steps = path === '' ? [] : path.split('/')
  return steps.reduce<SceneNode | undefined>((parent, step) => {
    if (!parent) return undefined
    const [name, rank = '0'] = step.split('#')
    const namesakes = graph.getChildren(parent.id).filter((layer) => escapedName(layer) === name)
    return namesakes.at(Number(rank))
  }, graph.getNode(rootId))
}
