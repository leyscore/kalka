import {
  writtenSource,
  type SceneGraph,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'

/**
 * Names in the code the texts that stand beside elements, which have no element of their own:
 * what a browser reads tells only the elements apart. Where it shows more or fewer texts than an
 * element holds, such as one a pseudo-element adds, nothing says which is which.
 */
export function nameTexts(
  graph: SceneGraph,
  roots: readonly SceneNode[],
  written: WrittenHTML | null
): void {
  const nodes = written && writtenSource(written)?.outline()
  if (!nodes) return
  const texts = new Map<number, number[]>()
  for (const { id, parent, kind } of nodes) {
    if (kind !== 'text' || parent === null) continue
    const beside = texts.get(parent)
    if (beside) beside.push(id)
    else texts.set(parent, [id])
  }
  const body = nodes.find((node) => node.kind === 'body')?.id
  const layers = roots.flatMap((root) => [
    root,
    ...graph.flattenTree(root.id).map(({ node }) => node)
  ])
  for (const node of layers) {
    const element = node.writtenElement ?? (roots.includes(node) ? body : undefined)
    const own = element === undefined ? undefined : texts.get(element)
    const loose = graph
      .getChildren(node.id)
      .filter((child) => child.type === 'TEXT' && child.writtenElement === null)
    if (!own || own.length !== loose.length) continue
    for (const [at, text] of loose.entries()) graph.updateNode(text.id, { writtenElement: own[at] })
  }
}
