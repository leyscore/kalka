import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { componentSignature } from '#core/design-system/components'

import { layersIn } from './place'

/** How many levels inside a component `componentSignature` looks at. */
const SIGNATURE_LEVELS = 4

/** The parts of a signature that cost nothing to read; copies of one element share them. */
function outline(layer: SceneNode): string {
  return `${layer.childIds.length}|${Math.round(layer.cornerRadius)}|${layer.htmlTag ?? ''}`
}

/** A layer and what its signature depends on inside it. */
function signedLayers(graph: SceneGraph, layer: SceneNode, levels = SIGNATURE_LEVELS): string[] {
  const ids = [layer.id]
  if (levels > 0)
    for (const inner of layersIn(graph, layer)) ids.push(...signedLayers(graph, inner, levels - 1))
  return ids
}

interface CatalogEntry {
  id: string
  name: string
  outline: string
  /** Written, with the layers it was read from, once a frame has the same outline. */
  signed?: { signature: string; layerIds: readonly string[] }
}

/** The document's components, by what their copies look like. */
export class ComponentCatalog {
  private entries = new Map<string, CatalogEntry>()
  private byOutline = new Map<string, CatalogEntry[]>()
  /** Layers in the document when the entries were listed. */
  private listedCount = 0

  constructor(private readonly graph: SceneGraph) {
    this.list()
  }

  /** The first component `layer` is a copy of. */
  copiedBy(layer: SceneNode): { id: string; name: string } | undefined {
    const alike = this.byOutline.get(outline(layer))
    if (!alike) return undefined
    const signature = componentSignature(this.graph, layer)
    return alike.find((entry) => this.signatureOf(entry) === signature)
  }

  /**
   * Takes edits into account. `edited` holds the layers they touched and the containers of
   * those; returns whether a layer may now be a copy of another component than before.
   */
  update(edited: ReadonlySet<string>): boolean {
    let changed = false
    let relist = this.graph.nodeCount !== this.listedCount
    for (const id of edited) {
      const layer = this.graph.getNode(id)
      const listed = layer?.type === 'COMPONENT' && layer.childIds.length > 0
      if (listed !== this.entries.has(id)) relist = true
    }
    for (const entry of this.entries.values()) {
      const layer = edited.has(entry.id) ? this.graph.getNode(entry.id) : undefined
      if (layer && (layer.name !== entry.name || outline(layer) !== entry.outline)) relist = true
      const before = entry.signed
      if (!before?.layerIds.some((id) => edited.has(id))) continue
      entry.signed = undefined
      if (!this.graph.hasNode(entry.id) || this.signatureOf(entry) !== before.signature)
        changed = true
    }
    return (relist && this.list()) || changed
  }

  private signatureOf(entry: CatalogEntry): string | undefined {
    const component = this.graph.getNode(entry.id)
    if (!entry.signed && component)
      entry.signed = {
        signature: componentSignature(this.graph, component),
        layerIds: signedLayers(this.graph, component)
      }
    return entry.signed?.signature
  }

  /** Lists the components in document order, keeping known signatures; tells what changed. */
  private list(): boolean {
    const before = this.entries
    this.entries = new Map()
    this.byOutline = new Map()
    this.listedCount = this.graph.nodeCount
    let same = true
    const order = before.keys()
    for (const layer of this.graph.getAllNodes()) {
      if (layer.type !== 'COMPONENT' || layer.childIds.length === 0) continue
      const known = before.get(layer.id)
      const entry: CatalogEntry = { id: layer.id, name: layer.name, outline: outline(layer) }
      same &&= order.next().value === entry.id
      same &&= known?.name === entry.name && known.outline === entry.outline
      entry.signed = known?.signed
      this.entries.set(entry.id, entry)
      const alike = this.byOutline.get(entry.outline)
      if (alike) alike.push(entry)
      else this.byOutline.set(entry.outline, [entry])
    }
    return !same || this.entries.size !== before.size
  }
}
