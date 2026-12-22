import { BoundValues, variableText, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** The words a text layer's variable has for it, if it is bound to one that has any. */
function boundText(graph: SceneGraph, { id, type, boundVariables }: SceneNode) {
  const variableId = type === 'TEXT' ? boundVariables.text : undefined
  return variableId ? variableText(graph.resolveVariableForNode(id, variableId)) : undefined
}

/**
 * Resolve values once occurrence hierarchy and modes exist; later variable and mode changes
 * re-resolve them through the editor's binding reconcile. Visibility uses the shared
 * override-aware resolver. Figma stores a bound layer's resolved characters, but an instance
 * override carries the binding alone, and a literal override of a bound layer is retired rather
 * than applied, so the binding, not the claim, decides what a bound layer reads.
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
