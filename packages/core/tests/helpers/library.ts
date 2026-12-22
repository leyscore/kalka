import {
  createLibraryRevision,
  type ComponentLibraryRevision,
  type PublishLibraryInput
} from '@kalka/core/library'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Layer = Partial<SceneNode> & { name: string }

/** A document to publish or to use a library in, drawn from short descriptions of layers. */
export class LibraryDocument {
  readonly graph = new SceneGraph()
  readonly pageId = this.graph.getPages()[0].id

  /** A component whose key is its name in lower case, unless the layer says another. */
  component(layer: Layer, parentId = this.pageId): SceneNode {
    const componentKey = layer.name.toLowerCase()
    return this.graph.createNode('COMPONENT', parentId, { componentKey, ...layer })
  }

  /** A set with a variant for each size. Variants take their set's key and size as theirs. */
  sizes(layer: Layer, sizes: string[], variant: (size: string) => Partial<SceneNode> = () => ({})) {
    const componentKey = layer.name.toLowerCase()
    const set = this.graph.createNode('COMPONENT_SET', this.pageId, { componentKey, ...layer })
    const variants = sizes.map((size, row) =>
      this.graph.createNode('COMPONENT', set.id, {
        name: `Size=${size}`,
        componentKey: `${componentKey}-${size.toLowerCase()}`,
        componentPropertyValues: { Size: size },
        y: row * 100,
        ...variant(size)
      })
    )
    return { set, variants }
  }

  text(parentId: string, text: string, layer: Partial<SceneNode> = {}): SceneNode {
    return this.graph.createNode('TEXT', parentId, { name: 'Label', text, ...layer })
  }

  instance(componentId: string, layer: Partial<SceneNode> = {}, parentId = this.pageId): SceneNode {
    const instance = this.graph.createInstance(componentId, parentId, layer)
    if (!instance) throw new Error(`No component ${componentId}`)
    return instance
  }

  byKey(componentKey: string): SceneNode {
    const found = this.graph
      .nodesOfType('COMPONENT', 'COMPONENT_SET')
      .find((node) => node.componentKey === componentKey)
    if (!found) throw new Error(`No component with key ${componentKey}`)
    return found
  }
}

/** Draws a document in one go. */
export function libraryDocument(draw: (document: LibraryDocument) => void): LibraryDocument {
  const document = new LibraryDocument()
  draw(document)
  return document
}

/** Publishes a document as the library `kit`. */
export function publishKit(
  { graph }: LibraryDocument,
  details: Partial<PublishLibraryInput> = {}
): Promise<ComponentLibraryRevision> {
  return createLibraryRevision({ libraryId: 'kit', name: 'Kit', graph, ...details })
}

/** Publishes two states of a library, the second after the first. */
export async function publishTwice(before: LibraryDocument, after: LibraryDocument) {
  const first = await publishKit(before)
  const latest = await publishKit(after, { previousRevisionId: first.manifest.revisionId })
  return { first, latest }
}

export const assetKeys = ({ manifest }: ComponentLibraryRevision): string[] =>
  manifest.assets.map((asset) => asset.key).sort()

export const assetHash = ({ manifest }: ComponentLibraryRevision, key: string) =>
  manifest.assets.find((asset) => asset.key === key)?.contentHash
