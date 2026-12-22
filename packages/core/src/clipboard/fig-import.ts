import { materializeFigFragment } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import {
  captureTransferredState,
  DEFAULT_FONT_FAMILY,
  removeGraphTransfer,
  applyGraphTransfer,
  prepareGraphTransfer,
  type SceneGraph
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

function moveRoots({ nodes, rootIds }: TransferPlan, dx: number, dy: number): void {
  const roots = new Set(rootIds)
  for (const { id, props } of nodes) {
    if (!roots.has(id)) continue
    props.x = (props.x ?? 0) + dx
    props.y = (props.y ?? 0) + dy
  }
}

/**
 * Reads layers copied in Figma, without touching the document yet: a copy that cannot be read
 * must leave it as it was. The steps it returns put the layers in and take them out again.
 */
export function prepareClipboardImport(
  records: NodeChange[],
  graph: SceneGraph,
  parentId: string,
  blobs: Uint8Array[] = [],
  offsetX = 0,
  offsetY = 0
) {
  const copied = materializeFigFragment(records, blobs, { missingComponent: 'detach-empty' })
  const { graph: source, rootIds, dependencyPageIds, sources: sourceIds } = copied
  const plan = prepareGraphTransfer({ source, rootIds, dependencyPageIds, target: graph, parentId })
  outlineRegions(plan)
  moveRoots(plan, offsetX, offsetY)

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
