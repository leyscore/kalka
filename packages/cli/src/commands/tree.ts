import type { TreeNodeResult, TreeResult } from '@kalka/core/rpc'

import { optionalNumber } from '#cli/args'
import { documentCommand } from '#cli/document-command'
import { layerTitle, tree, type TreeNode } from '#cli/format'

const options = {
  page: { type: 'string', description: 'Page name (default: first page)' },
  depth: { type: 'string', description: 'Max depth (default: unlimited)' }
} as const

/** A layer and the layers inside it, `depth` levels down. */
function branch(layer: TreeNodeResult, depth: number): TreeNode {
  const header = layerTitle(layer)
  if (!layer.children || depth <= 0) return { header }
  return { header, children: layer.children.map((child) => branch(child, depth - 1)) }
}

export default documentCommand({
  description: 'Print the node tree',
  options,
  rpc: 'tree',
  request: ({ page, depth }) => ({ page, depth: optionalNumber(depth) }),
  json: (data: TreeResult) => data.children,
  report: ({ page, children }, args) => {
    const maxDepth = optionalNumber(args.depth) ?? Infinity
    const root = {
      header: layerTitle(page),
      children: children.map((layer) => branch(layer, maxDepth))
    }
    return [tree(root, { maxDepth })]
  }
})
