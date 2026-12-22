import type { FigmaAPI, FigmaNodeProxy } from '#core/figma-api'

/** What a Figma-named read tool reads: the node it names, else the selection. */
export type FigmaToolTarget =
  | { kind: 'missing'; nodeId: string }
  | { kind: 'none' }
  | { kind: 'node' | 'selection'; nodes: FigmaNodeProxy[] }

/**
 * The layers a tool with Figma's `nodeId` argument reads: that node when one is named, the
 * selection when none is, and nothing when neither is, for the tool to fall back on its own.
 */
export function resolveFigmaToolTarget(figma: FigmaAPI, nodeId?: string): FigmaToolTarget {
  if (!nodeId) {
    const { selection } = figma.currentPage
    return selection.length > 0 ? { kind: 'selection', nodes: selection } : { kind: 'none' }
  }
  const named = figma.getNodeById(nodeId)
  return named ? { kind: 'node', nodes: [named] } : { kind: 'missing', nodeId }
}

/** The document's pages by ID and name, which Figma's tools list when a call names no node. */
export const documentPages = ({ root }: FigmaAPI): Array<{ id: string; name: string }> =>
  root.children.map(({ id, name }) => ({ id, name }))
