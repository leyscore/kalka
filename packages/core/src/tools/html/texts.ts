import type { HTMLSource } from '@kalka/engine'
import {
  writtenSource,
  type SceneGraph,
  type SceneNode,
  type WrittenHTML
} from '@kalka/scene-graph'

const letters = (text: string | undefined) => (text ?? '').replaceAll(/\s+/g, '')

/**
 * The layers of an element's own texts, in order. A bullet, or what a pseudo-element draws, is a
 * text of its own among them that no code says, so then only their words tell them apart; none
 * when they don't.
 */
function layersOfTexts(
  source: HTMLSource,
  own: readonly number[],
  loose: readonly SceneNode[]
): readonly SceneNode[] {
  if (own.length >= loose.length) return own.length === loose.length ? loose : []
  const found: SceneNode[] = []
  let at = 0
  for (const id of own) {
    const says = letters(source.element(id)?.text)
    while (at < loose.length && letters(loose[at].text) !== says) at++
    if (at === loose.length) return []
    found.push(loose[at++])
  }
  return found
}

/**
 * Names in the code the texts that stand beside elements, which have no element of their own:
 * what a browser reads tells only the elements apart.
 */
export function nameTexts(
  graph: SceneGraph,
  roots: readonly SceneNode[],
  written: WrittenHTML | null
): void {
  const source = written && writtenSource(written)
  if (!source) return
  const nodes = source.outline()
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
    if (!own) continue
    for (const [at, text] of layersOfTexts(source, own, loose).entries())
      graph.updateNode(text.id, { writtenElement: own[at] })
  }
}
