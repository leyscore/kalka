import { editableCopy } from './node-lock'
import type { SceneNode } from './types'

export function markSourceFieldsEdited(node: SceneNode, changeKeys: string[]): void {
  if (changeKeys.length === 0) return
  const editedFields = new Set(node.source.editedFields)
  for (const key of changeKeys) editedFields.add(key)
  const source = editableCopy(node.source)
  source.editedFields = [...editedFields]
  node.source = source
}
