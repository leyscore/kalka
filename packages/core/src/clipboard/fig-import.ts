import { omit } from 'es-toolkit'

import { materializeFigFragment } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import {
  captureTransferredState,
  DEFAULT_FONT_FAMILY,
  removeGraphTransfer,
  applyGraphTransfer,
  prepareGraphTransfer,
  STYLE_LINK_FIELDS,
  type GeometryPath,
  type SceneGraph,
  type SceneNode,
  type Vector
} from '@kalka/scene-graph'

import { regionFillGeometry } from '#core/vector/fill-geometry'

/** Whether any text in the document, or any of its runs, is set in Inter. */
function usesInter(graph: SceneGraph): boolean {
  for (const node of graph.nodesOfType('TEXT')) {
    if ((node.fontFamily || DEFAULT_FONT_FAMILY) === DEFAULT_FONT_FAMILY) return true
    if (node.styleRuns.some((run) => run.style.fontFamily === DEFAULT_FONT_FAMILY)) return true
  }
  return false
}

/**
 * Takes out of a copy the links to styles and modes that did not come with it, such as those of a
 * library, which nothing could resolve here. Layers keep the values they were copied with.
 */
function dropUnknownLinks(graph: SceneGraph) {
  const styles = new Set(
    Array.from(graph.nodesSetting('sharedStyleType'), ({ source }) => source.id)
  )
  const isUnknown = (styleId?: string | null) => typeof styleId === 'string' && !styles.has(styleId)
  const withKnownStyles = (paths: GeometryPath[]) =>
    paths.map((path) => (isUnknown(path.fillStyleId) ? omit(path, ['fillStyleId']) : path))

  for (const node of Array.from(graph.getAllNodes())) {
    const links = STYLE_LINK_FIELDS.filter((field) => isUnknown(node[field]))
    const modes = Object.entries(node.variableModes)
    const known = modes.filter(([collectionId, modeId]) =>
      graph.variableCollections.get(collectionId)?.modes.some((mode) => mode.modeId === modeId)
    )
    const changes: Partial<SceneNode> = Object.fromEntries(links.map((field) => [field, null]))
    if (known.length < modes.length) changes.variableModes = Object.fromEntries(known)
    for (const field of ['fillGeometry', 'strokeGeometry'] as const)
      if (node[field].some((path) => isUnknown(path.fillStyleId)))
        changes[field] = withKnownStyles(node[field])
    if (Object.keys(changes).length > 0)
      graph.preserveSourceMetadataDuring(() => graph.updateNode(node.id, changes))
  }
}

type TransferPlan = ReturnType<typeof prepareGraphTransfer>

/** A Figma copy has the paints of a vector's regions without the outlines to fill with them. */
function outlineRegions(plan: TransferPlan): void {
  for (const { props } of plan.nodes) {
    const network = props.vectorNetwork
    const outlined = (props.fillGeometry?.length ?? 0) > 0
    if (network && !outlined && network.regions.some((region) => region.fills))
      props.fillGeometry = regionFillGeometry(network)
  }
}

function moveRoots({ nodes, rootIds }: TransferPlan, { x: dx, y: dy }: Vector): void {
  const roots = new Set(rootIds)
  for (const { id, props } of nodes) {
    if (!roots.has(id)) continue
    props.x = (props.x ?? 0) + dx
    props.y = (props.y ?? 0) + dy
  }
}

/** Layers as Figma copies them: their records, and the shapes and texts these point at. */
export interface CopiedRecords {
  nodes: NodeChange[]
  blobs?: Uint8Array[]
}

/** The layer to paste into, and how far from where they were copied the layers go. */
export interface PastePlace {
  graph: SceneGraph
  parentId: string
  offset?: Vector
}

/**
 * Reads layers copied in Figma, without touching the document yet: a copy that cannot be read
 * must leave it as it was. The steps it returns put the layers in and take them out again.
 */
export function prepareClipboardImport(
  { nodes: records, blobs = [] }: CopiedRecords,
  { graph, parentId, offset }: PastePlace
) {
  const copied = materializeFigFragment(records, blobs, { missingComponent: 'detach-empty' })
  const { graph: source, rootIds, dependencyPageIds, sources: sourceIds } = copied
  dropUnknownLinks(source)
  const plan = prepareGraphTransfer({ source, rootIds, dependencyPageIds, target: graph, parentId })
  outlineRegions(plan)
  if (offset) moveRoots(plan, offset)

  // Figma laid the copy out with its own Inter. A document whose text does not use Inter yet
  // takes that one, which changes nothing in it; any other keeps the Inter it has.
  const before = graph.interVersion
  const after = usesInter(graph) ? before : source.interVersion
  const add = (layers: TransferPlan) => {
    graph.interVersion = after
    applyGraphTransfer(graph, layers)
  }
  /** What undo removes and redo puts back: the layers as pasted, or as `capture` last saw them. */
  let latest = plan
  return {
    plan,
    sourceIds,
    commit: () => add(plan),
    redo: () => add(latest),
    capture: () => {
      latest = captureTransferredState(graph, plan)
    },
    undo: () => {
      removeGraphTransfer(graph, latest)
      graph.interVersion = before
    }
  }
}
