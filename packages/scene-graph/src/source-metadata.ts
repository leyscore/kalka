import { union } from 'es-toolkit/array'

import type { SceneNode } from './types'

export function markSourceFieldsEdited(node: SceneNode, changeKeys: string[]): void {
  if (changeKeys.length === 0) return
  const editedFields = union(node.source.editedFields, changeKeys)
  node.source = { ...node.source, editedFields }
}
