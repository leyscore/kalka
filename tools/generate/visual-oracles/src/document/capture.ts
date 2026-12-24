import type { CapturedNode } from '#visual/document/node'

import type { Color, SceneGraph } from '@kalka/scene-graph'
import { getWorldMatrix } from '@kalka/scene-graph/coordinate'

interface Paint {
  /** Strokes carry no type: the graph paints them with one solid color. */
  type?: string
  visible?: boolean
  opacity: number
  color: Color
}

/** Figma reports a solid paint's transparency as its opacity, and drawing reads it there too. */
function describePaints(paints: readonly Paint[]): string[] {
  return paints
    .filter((paint) => paint.visible !== false)
    .map(({ type = 'SOLID', color, opacity }) => {
      if (type !== 'SOLID') return type
      const channels = [color.r, color.g, color.b].map((channel) => Math.round(channel * 255))
      return `SOLID ${channels.join(',')} ${Math.round(opacity * 100)}%`
    })
}

/** Lists a layer and everything under it. `sources` maps the archive's ids to the graph's. */
export function captureLayer(
  graph: SceneGraph,
  rootId: string,
  sources: ReadonlyMap<string, string>
): CapturedNode[] {
  const archiveIds = new Map<string | null, string>()
  for (const [archiveId, id] of sources) archiveIds.set(id, archiveId)

  const capture = (id: string, path: number[]): CapturedNode[] => {
    const node = graph.getNode(id)
    if (!node) throw new Error(`Missing graph node ${id}`)
    const world = getWorldMatrix(node, graph)
    const { type, name, visible, width, height } = node
    return [
      {
        path,
        type,
        name,
        visible,
        x: world[2],
        y: world[5],
        width,
        height,
        text: type === 'TEXT' ? node.text : null,
        main: type === 'INSTANCE' ? (archiveIds.get(node.componentId) ?? null) : null,
        fills: describePaints(node.fills),
        strokes: describePaints(node.strokes)
      },
      ...graph.getChildren(id).flatMap((child, index) => capture(child.id, [...path, index]))
    ]
  }
  return capture(rootId, [])
}

/** Lists every page, each path led by the page's position, so two captures line up. */
export function captureDocument(
  graph: SceneGraph,
  sources: ReadonlyMap<string, string>
): CapturedNode[] {
  return graph.getPages().flatMap((page, position) =>
    captureLayer(graph, page.id, sources).map((node) => ({
      ...node,
      path: [position, ...node.path]
    }))
  )
}

/** Takes the same capture inside Figma, and refuses to if another document is open. */
export function figmaCaptureScript(fileKey: string, rootId: string): string {
  return `
if (figma.fileKey !== ${JSON.stringify(fileKey)}) throw new Error('Wrong Figma document');
const root = await figma.getNodeByIdAsync(${JSON.stringify(rootId)});
if (!root) throw new Error('Missing Figma root');
figma.skipInvisibleInstanceChildren = false;
const describe = (paints) => (Array.isArray(paints) ? paints : [])
  .filter((paint) => paint.visible !== false)
  .map(({ type, color, opacity = 1 }) => type === 'SOLID'
    ? 'SOLID ' + [color.r, color.g, color.b].map((c) => Math.round(c * 255)).join(',') + ' ' + Math.round(opacity * 100) + '%'
    : type);
const capture = (node, path) => [
  {
    path, type: node.type, name: node.name, visible: node.visible,
    x: node.absoluteTransform[0][2], y: node.absoluteTransform[1][2],
    width: node.width, height: node.height,
    text: node.type === 'TEXT' ? node.characters : null,
    main: (node.type === 'INSTANCE' && node.mainComponent?.id) || null,
    fills: describe(node.fills), strokes: describe(node.strokes)
  },
  ...(node.children ?? []).flatMap((child, index) => capture(child, [...path, index]))
];
return { fileKey: figma.fileKey, rootId: root.id, nodes: capture(root, []) };`
}
