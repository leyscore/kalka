import type { SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { boxFields, type Fields, type Props } from '../fields'
import { childElements, ownText, type TreeNode } from '../tree'
import { componentFields, componentScope } from './component-properties'
import type { RenderScene } from './scene'
import type { DesignJSXServices } from './services'

const DEFAULT_SIZE = 24

/** How big to draw `<svg>`: to its longer side, or to `size`. */
function svgSize({ w, h, size }: Props): number {
  const longest = Math.max(typeof w === 'number' ? w : 0, typeof h === 'number' ? h : 0)
  return longest > 0 ? longest : ((size as number | undefined) ?? DEFAULT_SIZE)
}

async function loadArtwork<Artwork>(
  services: DesignJSXServices<Artwork>,
  tree: TreeNode
): Promise<{ artwork: Artwork; size: number }> {
  const { props } = tree
  if (tree.type === 'icon') {
    const name = props.name as string | undefined
    if (!name) throw new Error('<Icon> requires a name prop (e.g. name="lucide:heart")')
    const size = (props.size as number | undefined) ?? DEFAULT_SIZE
    const artwork = await services.icon(name, size)
    if (!artwork) throw new Error(`Icon "${name}" not found`)
    return { artwork, size }
  }
  const size = svgSize(props)
  const body = typeof props.body === 'string' && props.body ? props.body : ownText(tree)
  const artwork = services.svg({ body, elements: childElements(tree), props }, size)
  if (artwork) return { artwork, size }
  throw new Error('<svg> requires SVG markup, a body prop, or supported SVG shape children')
}

/** Draws `<Icon>` and inline `<svg>`, which take a size, a color, and a place but no style. */
export async function renderArtwork<Artwork>(
  { graph, services }: Pick<RenderScene<Artwork>, 'graph' | 'services'>,
  tree: TreeNode,
  parentId: string
): Promise<SceneNode> {
  const { props } = tree
  const followed = componentFields(props, 'VECTOR', componentScope(graph, parentId))
  const { artwork, size } = await loadArtwork(services, tree)
  const overrides: Fields = {}
  if (props.label) overrides.name = props.label as string
  boxFields(props, overrides, graph.getNode(parentId)?.layoutMode ?? 'NONE')
  overrides.width ??= size
  overrides.height ??= size
  const color = parseColor((props.color as string | undefined) ?? '#000000')
  const node = services.createArtwork(graph, artwork, { parentId, size, color, overrides })
  if (Object.keys(followed).length > 0) graph.updateNode(node.id, followed)
  return node
}
