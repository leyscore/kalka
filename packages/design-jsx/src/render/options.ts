import type { SceneNode } from '@kalka/scene-graph'

import type { TreeNode } from '../tree'

/** Told of each layer an element drew, once what is inside it is drawn too. */
export type LayerListener = (tree: TreeNode, node: SceneNode) => void

/** Where the roots go. Without a parent, that is the document's first page. */
export interface RenderOptions {
  parentId?: string
  x?: number
  y?: number
  onNode?: LayerListener
}
