import {
  embedClipboardImages,
  encodeFigmaClipboard,
  type FigmaClipboardAssetType
} from '@kalka/fig/clipboard'
import { placeSlotContent, type FigNodeChangeExportRuntime } from '@kalka/fig/node-change'
import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import {
  derivedAssetKey,
  derivedAssetVersion,
  ownsSlotContent,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { fractionalPosition } from '@kalka/scene-graph/order-keys'
import { randomInt } from '@kalka/scene-graph/random'

import { withFigExportRuntime } from '#core/canvas/text/shape'
import { withDeletedComponents } from '#core/io/formats/fig/deleted-components'
import { FigIdentities } from '#core/io/formats/fig/identities'
import { variableRecords } from '#core/io/formats/fig/variables'
import {
  settleFontDigestMap,
  makeCanvasNodeChange,
  makeDocumentNodeChange,
  ExportSession,
  writeLayer
} from '#core/kiwi/fig/node-change/serialize'
import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

/* A copy for Figma is a small file: the copied layers on one page, what they need on another. */
const DOCUMENT: Readonly<GUID> = { sessionID: 0, localID: 0 }
const COPIED: Readonly<GUID> = { sessionID: 0, localID: 1 }
const NEEDED: Readonly<GUID> = { sessionID: 0, localID: 2 }
const FIRST_LAYER_ID = 100

/** Layers as Figma's own clipboard HTML, which Figma pastes; null when there is none to write. */
export function buildFigmaClipboardHTML(
  nodes: SceneNode[],
  graph: SceneGraph,
  assetType: FigmaClipboardAssetType = 'UNKNOWN'
): Promise<string | null> {
  const keyed = withLibraryKeys(withDeletedComponents(graph))
  return withFigExportRuntime(keyed, undefined, async (runtime) => {
    // Bringing back a deleted component can change which one a copied layer shows.
    const copied = nodes.map((node) => keyed.getNode(node.id) ?? node)
    const { records, blobs } = await clipboardRecords(copied, keyed, runtime)
    embedClipboardImages(records, blobs, keyed.images)
    return encodeFigmaClipboard(records, blobs, randomInt(), assetType)
  })
}

/**
 * The document with a key on every variable and collection. A paste finds variables by key, and
 * one Figma does not have stays bound as a library's, while one made in Kalka has no key at all.
 * Those get one from their ID, in a copy. Figma remembers what a key and version stood for, so
 * the version comes from the content: an edited variable pastes as it now is.
 */
function withLibraryKeys(graph: SceneGraph): SceneGraph {
  const collections = keyedCopies('collection', graph.variableCollections)
  const variables = keyedCopies('variable', graph.variables)
  if (!collections && !variables) return graph
  const copy = cloneSceneGraphForFigExport(graph)
  copy.variableCollections = collections ?? new Map(graph.variableCollections)
  copy.variables = variables ?? new Map(graph.variables)
  return copy
}

/** The assets, with a key on those that had none; null when they all have one. */
function keyedCopies<Asset extends { key?: string; version?: string }>(
  kind: string,
  assets: ReadonlyMap<string, Asset>
): Map<string, Asset> | null {
  const copies = new Map(assets)
  let added = false
  for (const [id, asset] of assets) {
    if (asset.key) continue
    const version = derivedAssetVersion(JSON.stringify(asset))
    copies.set(id, { ...asset, key: derivedAssetKey(`${kind}:${id}`), version })
    added = true
  }
  return added ? copies : null
}

interface ClipboardRecords {
  records: NodeChange[]
  blobs: Uint8Array[]
}

async function clipboardRecords(
  nodes: SceneNode[],
  graph: SceneGraph,
  runtime: FigNodeChangeExportRuntime
): Promise<ClipboardRecords> {
  const fontDigestMap = await settleFontDigestMap(graph)
  const styles = graph.nodesSetting('sharedStyleType')
  const ids = new FigIdentities(graph, { firstLocalId: FIRST_LAYER_ID })
  ids.assignVariables()
  ids.assignStyles(styles)

  const blobs: Uint8Array[] = []
  const slotContentRecords: NodeChange[] = []
  const options = {
    runtime,
    fontDigestMap,
    slotContentRecords,
    nodeIdToGuid: ids.layers,
    assignedGuidValues: ids.taken,
    varIdToGuid: ids.variables,
    modeIdToGuid: ids.modes,
    // An instance can be written apart from the component whose properties it sets.
    propertyIdToGuid: new Map<string, GUID>()
  }
  const write = (node: SceneNode, canvas: GUID, index: number) =>
    writeLayer(new ExportSession(graph, blobs, ids.nextLocalId, options), node, canvas, index)

  const copied = nodes.flatMap((node) => withDescendants(graph, node))
  const copiedIds = new Set(copied.map((node) => node.id))
  const needed = [
    ...missingComponents(graph, nodes, copiedIds),
    ...styles.filter((style) => !copiedIds.has(style.id))
  ]
  const records: NodeChange[] = [
    makeDocumentNodeChange({ ...DOCUMENT }, graph.documentColorSpace),
    makeCanvasNodeChange(
      { ...COPIED },
      { parent: DOCUMENT, position: fractionalPosition(0) },
      { name: 'Page 1' }
    ),
    ...nodes.flatMap((node, index) => write(node, COPIED, index))
  ]
  const hasSlotContent = copied.some((node) => ownsSlotContent(graph, node))
  if (needed.length > 0 || graph.variableCollections.size > 0 || hasSlotContent) {
    const name = 'Clipboard dependencies'
    const hidden = { internalOnly: true }
    records.push(
      makeCanvasNodeChange(
        { ...NEEDED },
        { parent: DOCUMENT, position: fractionalPosition(1) },
        { name: name, ...hidden }
      )
    )
  }
  records.push(...needed.flatMap((node) => write(node, NEEDED, 0)))
  const variables = variableRecords(graph, ids, NEEDED)
  records.push(...variables)
  // Writing the instances above gathered what their slots hold, which goes after all the rest.
  const first = needed.length + variables.length
  placeSlotContent(slotContentRecords, NEEDED, first, fractionalPosition)
  records.push(...slotContentRecords)
  writeLineHeights(records, graph, ids)
  return { records, blobs }
}

function withDescendants(graph: SceneGraph, node: SceneNode): SceneNode[] {
  const children = graph.getChildren(node.id)
  return [node, ...children.flatMap((child) => withDescendants(graph, child))]
}

/** The components of the copied instances that are not copied themselves, nested ones included. */
function missingComponents(
  graph: SceneGraph,
  nodes: readonly SceneNode[],
  copiedIds: ReadonlySet<string>
): SceneNode[] {
  const missing: SceneNode[] = []
  const known = new Set(copiedIds)
  const search = (node: SceneNode): void => {
    if (node.type === 'INSTANCE' && node.componentId && !known.has(node.componentId)) {
      const component = graph.getNode(node.componentId)
      if (!component) throw new Error(`Missing clipboard component ${node.componentId}`)
      known.add(component.id)
      // An instance within a component can stand for its own copies: that component has it.
      if (component.type !== 'INSTANCE') missing.push(component)
      search(component)
    }
    for (const child of graph.getChildren(node.id)) search(child)
  }
  for (const node of nodes) search(node)
  return missing
}

/** Figma's paste reads a text's line height off its record, where a file may leave it out. */
function writeLineHeights(records: NodeChange[], graph: SceneGraph, ids: FigIdentities): void {
  const layerOf = new Map([...ids.layers].map(([id, guid]) => [guidToString(guid), id]))
  for (const record of records) {
    const id = record.type === 'TEXT' && record.guid ? layerOf.get(guidToString(record.guid)) : null
    const text = id ? graph.getNode(id) : undefined
    if (text?.type !== 'TEXT') continue
    record.lineHeight = text.lineHeight
      ? { value: text.lineHeight, units: 'PIXELS' }
      : { value: 100, units: 'PERCENT' }
  }
}
