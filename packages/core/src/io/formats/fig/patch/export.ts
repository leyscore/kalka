import {
  figCheckpointRecords,
  type FigArchiveRecordInfo,
  type FigRecordPatch,
  type WrittenPage
} from '@kalka/fig'
import { nameImagesForFigma, type FigNodeChangeExportRuntime } from '@kalka/fig/node-change'
import { guidToString, stringToGuid } from '@kalka/kiwi/fig/guid'
import { computeImageHash, type SceneGraph } from '@kalka/scene-graph'

import { figFileContents, type FigFileExtrasOptions } from '#core/io/formats/fig/contents'
import { FigRecordWriter, type FigRecord } from '#core/io/formats/fig/record-writer'
import { variableRecords } from '#core/io/formats/fig/variables'
import { figArchive, type FigArchiveAccess } from '#core/kiwi/fig/session/archive'
import { archiveChanges, type ArchiveChangeSummary } from '#core/kiwi/fig/session/archive-changes'
import {
  isReaderPagePending,
  populateFigPage,
  readerCheckpoint
} from '#core/kiwi/fig/session/document-state'

import { narrowToChangedFields, type RecordWriter } from './fields'
import { enclosingComponent, planPatch, UnpatchableChangeError, type PatchPlan } from './plan'

/**
 * Writes an edited document as the `.fig` it was opened from, with the records of what changed
 * replaced. Only those are written here; whatever holds the archive, in the browser the worker
 * that reads it, puts them in and packs the file. Null for a document opened from no archive, or
 * edited in a way only a whole file can hold.
 */
export async function writePatchedFigFile(
  graph: SceneGraph,
  runtime: FigNodeChangeExportRuntime,
  options: FigFileExtrasOptions = {}
): Promise<Uint8Array | null> {
  const archive = figArchive(graph)
  const changes = archiveChanges(graph)
  if (!archive || !changes || !archivedLayers(graph)) return null
  await loadPagesUsingEdits(graph, archive, changes)
  // Read after loading, which adds the layers of the pages it loads.
  const recordOwners = archivedLayers(graph)
  if (!recordOwners) return null
  const info = await archive.info()
  const built = await buildPatch({ graph, runtime, info, changes, recordOwners })
  if (!built) return null
  const { patch, writtenPages } = built
  const imageNames = nameImagesForFigma(patch.records, graph.images)
  const contents = await figFileContents(graph, imageNames, options)
  const held = new Set(info.imageHashes.map((hash) => `images/${hash}`))
  const images = contents.images.filter(({ name }) => !held.has(name))
  // The code of an artboard on a page nobody opened is still the archive's.
  const removed = new Set(patch.removed.map(guidToString))
  const keptWrittenPageIds = info.writtenPageIds.filter(
    (guid) => !recordOwners.has(guid) && !removed.has(guid)
  )
  return archive.patch(patch, { ...contents, images, writtenPages, keptWrittenPageIds })
}

const checkedArchives = new WeakMap<FigArchiveAccess, Promise<boolean>>()

/**
 * Whether Figma can read the images of the archive a document was opened from, which it looks up
 * by the SHA-1 of their bytes. Kalka once named them otherwise, and records left as they were
 * point at the old names, so only writing such a file whole mends it. An archive never changes:
 * one check answers for good.
 */
export function archiveImagesNamedForFigma(graph: SceneGraph): Promise<boolean> {
  const archive = figArchive(graph)
  if (!archive) return Promise.resolve(true)
  const known = checkedArchives.get(archive)
  if (known) return known
  const check = archive.info().then(({ imageHashes }) =>
    imageHashes.every((name) => {
      const image = graph.images.get(name)
      return !image || computeImageHash(image) === name
    })
  )
  checkedArchives.set(archive, check)
  return check
}

/** The layer each record of the archive became, by GUID; null once that is not known. */
function archivedLayers(graph: SceneGraph): ReadonlyMap<string, string> | null {
  const checkpoint = readerCheckpoint(graph)
  return checkpoint ? figCheckpointRecords(checkpoint) : null
}

/**
 * Loads the pages with instances of edited components. As the archive has them, those instances
 * repeat what the component was; loaded, they follow the edit and are written with it.
 */
async function loadPagesUsingEdits(
  graph: SceneGraph,
  archive: FigArchiveAccess,
  { touched }: ArchiveChangeSummary
): Promise<void> {
  const recordOwners = archivedLayers(graph)
  if (!recordOwners) return
  const edited = new Set([...touched].map((id) => enclosingComponent(graph, id)?.id))
  const components = [...recordOwners].flatMap(([guid, id]) => (edited.has(id) ? [guid] : []))
  if (components.length === 0) return
  for (const guid of await archive.componentPages(components)) {
    const pageId = recordOwners.get(guid)
    if (pageId && isReaderPagePending(graph, pageId)) populateFigPage(graph, pageId)
  }
}

interface PatchRequest {
  graph: SceneGraph
  runtime: FigNodeChangeExportRuntime
  info: FigArchiveRecordInfo
  changes: ArchiveChangeSummary
  recordOwners: ReadonlyMap<string, string>
}

async function buildPatch(
  request: PatchRequest
): Promise<{ patch: FigRecordPatch; writtenPages: WrittenPage[] } | null> {
  const { graph, runtime, info, changes, recordOwners } = request
  const plan = planUnlessUnpatchable(request)
  if (!plan) return null
  const { resourceIds } = changes
  const writer = await FigRecordWriter.create(graph, runtime, { info, recordOwners, resourceIds })
  const layers = layerRecords(writer, plan)
  if (!layers) return null
  // The document's settings, and data plugins keep on it, are on a record of its own.
  const written =
    changes.documentChanged || changes.touched.has(graph.rootId)
      ? [documentRecord(writer, info), ...layers]
      : layers
  if (plan.replaceVariables) written.push(...hiddenPageVariables(writer, written))
  const { records, fields } = await narrowToChangedFields(
    graph,
    runtime,
    info,
    recordOwners,
    written,
    archivedRecords
  )
  return {
    patch: {
      records,
      fields,
      blobs: writer.blobs.slice(info.blobCount),
      removed: plan.removed,
      replaceVariables: plan.replaceVariables
    },
    writtenPages: writer.writtenPages()
  }
}

function planUnlessUnpatchable({ graph, changes, recordOwners }: PatchRequest): PatchPlan | null {
  try {
    return planPatch(graph, changes, recordOwners)
  } catch (error) {
    if (error instanceof UnpatchableChangeError) return null
    throw error
  }
}

/** The document as the archive had it, written the way the patch is, to compare with it. */
const archivedRecords: RecordWriter = (writer, layers, info) => {
  const orderKeys = new Map<string, string>()
  for (const id of layers) {
    const orderKey = writer.graph.getNode(id)?.source.orderKey
    if (orderKey) orderKeys.set(id, orderKey)
  }
  const records = layerRecords(writer, { layers, orderKeys })
  if (!records) return null
  return [documentRecord(writer, info), ...records, ...hiddenPageVariables(writer, records)]
}

/** The document's record, under the GUID the archive has it under. */
function documentRecord(writer: FigRecordWriter, { documentId }: FigArchiveRecordInfo): FigRecord {
  const { documentRecord: record } = writer
  return documentId ? { ...record, guid: stringToGuid(documentId) } : record
}

/** Every variable, and the hidden page they are on when neither the archive nor `written` has it. */
function hiddenPageVariables(writer: FigRecordWriter, written: readonly FigRecord[]): FigRecord[] {
  const { graph, ids, hiddenCanvas } = writer
  if (!hiddenCanvas) return []
  const variables = variableRecords(graph, ids, hiddenCanvas.guid)
  const isNew = hiddenCanvas.pageId === null && !written.includes(hiddenCanvas.record)
  return isNew ? [hiddenCanvas.record, ...variables] : variables
}

/**
 * The records of these layers, without the layers inside them, whose own records stay. Null when
 * one cannot go into an archive: slot content, or a layer whose parent has no record.
 */
function layerRecords(
  writer: FigRecordWriter,
  { layers, orderKeys }: Pick<PatchPlan, 'layers' | 'orderKeys'>
): FigRecord[] | null {
  const { graph, ids, canvases, hiddenCanvas } = writer
  const records: FigRecord[] = []
  for (const id of parentsFirst(graph, layers)) {
    const node = graph.getNode(id)
    if (!node) continue
    if (node.type === 'CANVAS') {
      const canvas = canvases.find(({ pageId }) => pageId === id)
      if (canvas) records.push(canvas.record)
      continue
    }
    if (node.sharedStyleType !== null) {
      if (!hiddenCanvas) return null
      const { guid, record, pageId } = hiddenCanvas
      if (pageId === null && !records.includes(record)) records.push(record)
      records.push(...writer.layer(node, guid, 0, { orderKeys, writeChildren: false }))
      continue
    }
    const siblings = node.parentId ? graph.getNode(node.parentId)?.childIds : undefined
    if (!node.parentId || !siblings) continue
    const parent = ids.layers.get(node.parentId)
    if (!parent) return null
    const place = siblings.indexOf(id)
    records.push(...writer.layer(node, parent, place, { orderKeys, writeChildren: false }))
  }
  return writer.slotContent.length > 0 ? null : records
}

/** The layers from the outside in, so that a new one has its GUID before those in it name it. */
function parentsFirst(graph: SceneGraph, layers: ReadonlySet<string>): string[] {
  const depth = (id: string): number => {
    const parentId = graph.getNode(id)?.parentId
    return parentId ? depth(parentId) + 1 : 0
  }
  return [...layers].toSorted((outer, inner) => depth(outer) - depth(inner))
}
