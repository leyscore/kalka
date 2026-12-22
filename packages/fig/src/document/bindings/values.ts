import { BoundValues, variableText, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** The words a text layer's variable has for it, if it is bound to one that has any. */
function boundText(graph: SceneGraph, { id, type, boundVariables }: SceneNode) {
  const variableId = type === 'TEXT' ? boundVariables.text : undefined
  return variableId ? variableText(graph.resolveVariableForNode(id, variableId)) : undefined
}

/**
 * Gives each layer the visibility and words its variables say, once instances have their layers and
 * modes are known; the editor takes over from there. An instance's override can name a variable
 * without the words it stands for, so the words in the file are not to be trusted for a bound
 * layer.
 */
export function applyDocumentValueBindings(
  graph: SceneGraph,
  materialized: readonly SceneNode[]
): void {
  for (const node of materialized) {
    if (node.boundVariables.visible) {
      const { visible } = new BoundValues(graph, node).content()
      if (visible !== undefined) graph.updateNode(node.id, { visible })
    }
    const text = boundText(graph, node)
    if (text !== undefined && text !== node.text) graph.updateNode(node.id, { text })
  }
}
