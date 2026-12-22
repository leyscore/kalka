import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/** Whether a layer can be edited here, and otherwise which library it is to be edited in. */
export type NodeEditCapability =
  | { editable: true }
  | { editable: false; reason: 'library-definition'; libraryId: string; assetKey: string }

export class ReadOnlyLibraryDefinitionError extends Error {
  override readonly name = 'ReadOnlyLibraryDefinitionError'

  constructor(
    readonly libraryId: string,
    readonly assetKey: string
  ) {
    super(`This component belongs to library ${libraryId}. Edit the source library to change it.`)
  }
}

/** A layer inside a component a library owns is as read-only as the component. */
export function getNodeEditCapability(graph: SceneGraph, nodeId: string): NodeEditCapability {
  let node: SceneNode | undefined = graph.getNode(nodeId)
  while (node && !node.librarySource?.readOnly)
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  const identity = node?.librarySource?.identity
  if (!identity) return { editable: true }
  const { libraryId, assetKey } = identity
  return { editable: false, reason: 'library-definition', libraryId, assetKey }
}

export function assertNodeEditable(graph: SceneGraph, nodeId: string): void {
  const capability = getNodeEditCapability(graph, nodeId)
  if (capability.editable) return
  throw new ReadOnlyLibraryDefinitionError(capability.libraryId, capability.assetKey)
}
