import { BoundValues, variableText, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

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
    if (node.type !== 'TEXT') continue
    const variableId = node.boundVariables.text
    if (!variableId) continue
    const text = variableText(graph.resolveVariableForNode(node.id, variableId))
    if (text === undefined || text === node.text) continue
    graph.updateNode(node.id, { text })
  }
}
