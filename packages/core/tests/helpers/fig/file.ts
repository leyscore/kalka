import { exportFigFile } from '@kalka/core/io'
import { initCodec } from '@kalka/core/kiwi'
import { createFigDocumentSession, materializeDocument, parseFigBuffer } from '@kalka/fig'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

type Session = ReturnType<typeof createFigDocumentSession>
type SessionOptions = Parameters<typeof createFigDocumentSession>[1]
type Resumed = Parameters<typeof createFigDocumentSession>[2]

/** The `.fig` file of a new document, drawn from its empty first page. */
export async function draw(
  drawing: (graph: SceneGraph, page: SceneNode) => void
): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  drawing(graph, graph.getPages()[0])
  return exportFigFile(graph)
}

/** A file's bytes alone, as the readers take them. */
export const bufferOf = (file: Uint8Array): ArrayBuffer => file.slice().buffer as ArrayBuffer

/** The records of a file under their GUIDs. */
export function recordsIn(file: Uint8Array): Map<string, NodeChange> {
  const records = new Map<string, NodeChange>()
  for (const record of parseFigBuffer(bufferOf(file)).nodeChanges)
    if (record.guid) records.set(guidToString(record.guid), record)
  return records
}

const REOPENED = 'The layer to find again'

/**
 * Saves a document and opens it again: the layer as it now is, the first layer in it, and the
 * record it was saved as. The layer is renamed, for an unedited file is saved as it was.
 */
export async function reopenLayer(graph: SceneGraph, { id }: SceneNode) {
  graph.updateNode(id, { name: REOPENED })
  await initCodec()
  const { nodeChanges, blobs } = parseFigBuffer(bufferOf(await exportFigFile(graph)))
  const { graph: reopened } = materializeDocument(nodeChanges, blobs, { derivedBounds: true })
  const layers = [...reopened.getAllNodes()].filter(({ name }) => name === REOPENED)
  const record = nodeChanges.find(({ name }) => name === REOPENED)
  if (layers.length !== 1 || !record) throw new Error(`Found ${layers.length} layers again`)
  const [layer] = layers
  return { graph: reopened, layer, inner: reopened.getChildren(layer.id)[0], record }
}

/** A file read page by page into one document, whose pages go by their place in it. */
export class PagedFile {
  readonly session: Session
  readonly graph: SceneGraph

  constructor(
    readonly file: Uint8Array,
    options: SessionOptions = {},
    resumed?: Resumed
  ) {
    this.session = createFigDocumentSession(bufferOf(file), options, resumed)
    this.graph = this.session.graph
  }

  /** The same file, read on into the same document from where this one was, or had been. */
  resume(checkpoint = this.session.checkpoint()): PagedFile {
    return new PagedFile(this.file, {}, { graph: this.graph, checkpoint })
  }

  /** Reads a page and gives the layers on it. */
  load(index: number): SceneNode[] {
    this.session.loadPage(this.session.pages[index].id)
    return this.layersOn(index)
  }

  pageId(index: number): string {
    const id = this.session.graphPageId(this.session.pages[index].id)
    if (!id) throw new Error(`Page ${index} is not in the document`)
    return id
  }

  layersOn(index: number): SceneNode[] {
    return this.graph.getChildren(this.pageId(index))
  }

  /** Every layer of a type that the document holds by now. */
  all(type: SceneNode['type']): SceneNode[] {
    return [...this.graph.getAllNodes()].filter((node) => node.type === type)
  }
}
