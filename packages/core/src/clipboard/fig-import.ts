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
  type SceneNode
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

/** Interpret in isolation before any destination mutation. */
export function prepareClipboardImport(
  changes: NodeChange[],
  graph: SceneGraph,
  parentId: string,
  blobs: Uint8Array[] = [],
  offsetX = 0,
  offsetY = 0
) {
  const fragment = materializeFigFragment(changes, blobs, { missingComponent: 'detach-empty' })
  dropUnknownLinks(fragment.graph)
  const plan = prepareGraphTransfer({
    source: fragment.graph,
    rootIds: fragment.rootIds,
    dependencyPageIds: fragment.dependencyPageIds,
    target: graph,
    parentId
  })
  // A Figma copy carries a vector's region paints but no fill geometry to draw them with.
  for (const node of plan.nodes) {
    const network = node.props.vectorNetwork
    if (node.props.fillGeometry?.length || !network?.regions.some((region) => region.fills))
      continue
    node.props.fillGeometry = regionFillGeometry(network)
  }
  const roots = new Set(plan.rootIds)
  for (const node of plan.nodes)
    if (roots.has(node.id)) {
      node.props.x = (node.props.x ?? 0) + offsetX
      node.props.y = (node.props.y ?? 0) + offsetY
    }
  // Figma's text keeps the Inter Figma laid it out with in a document whose own text does not
  // use Inter yet, so switching changes nothing already there; elsewhere it takes the document's.
  const interBefore = graph.interVersion
  const interAfter = usesInter(graph) ? interBefore : fragment.graph.interVersion
  let snapshot = plan
  const operation = {
    sourceIds: fragment.sources,
    plan,
    capture: () => {
      snapshot = captureTransferredState(graph, plan)
    },
    undo: () => {
      removeGraphTransfer(graph, snapshot)
      graph.interVersion = interBefore
    },
    redo: () => {
      graph.interVersion = interAfter
      applyGraphTransfer(graph, snapshot)
    },
    commit: () => {
      graph.interVersion = interAfter
      applyGraphTransfer(graph, plan)
    }
  }
  return operation
}
