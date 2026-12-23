import { deflateSync, inflateSync } from 'fflate'

import {
  FIG_CANVAS_COMMENT,
  renameFigArchive,
  writtenPagesEntries,
  type WriteFigArchiveInput
} from '@kalka/fig'
import {
  nameImagesForFigma,
  placeSlotContent,
  type FigNodeChangeExportRuntime
} from '@kalka/fig/node-change'
import { getCompiledSchema, getSchemaBytes, initCodec } from '@kalka/kiwi/fig/codec'
import { ByteBuffer, compileSchema, decodeBinarySchema } from '@kalka/kiwi/schema-runtime'
import type { SceneGraph } from '@kalka/scene-graph'
import { fractionalPosition } from '@kalka/scene-graph/order-keys'

import { withFigExportRuntime } from '#core/canvas/text/shape'
import { IS_TAURI } from '#core/constants/environment'
import { packFigArchive } from '#core/io/formats/fig/compress'
import { figFileContents, type FigFileExtrasOptions } from '#core/io/formats/fig/contents'
import {
  hasDeletedComponents,
  withDeletedComponents
} from '#core/io/formats/fig/deleted-components'
import { archiveImagesNamedForFigma, writePatchedFigFile } from '#core/io/formats/fig/patch/export'
import { FigRecordWriter, type FigCanvas, type FigRecord } from '#core/io/formats/fig/record-writer'
import { variableRecords } from '#core/io/formats/fig/variables'
import { withPagesClosed } from '#core/io/pages-closed'
import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'
import {
  hasPendingReaderPages,
  populateFigInternalPages,
  populateReaderExport
} from '#core/kiwi/fig/session/document-state'
import { originalFigArchive } from '#core/kiwi/fig/session/original-archive'

export type { FigFileExtrasOptions }

/**
 * Writes the document as a `.fig`, changing as little as it can of the file it was opened from:
 * an unedited document is that file, under its new name if it has one, and an edited one is that
 * file with the edited records replaced. Any other document is written whole.
 */
export async function exportFigFile(
  graph: SceneGraph,
  options: FigFileExtrasOptions = {}
): Promise<Uint8Array> {
  // Figma cannot read the images of some files Kalka once wrote; writing them whole mends them.
  const reusable = await archiveImagesNamedForFigma(graph)
  const opened = reusable ? await originalFigArchive(graph) : null
  if (opened) {
    const file = options.documentName ? renameFigArchive(opened, options.documentName) : opened
    // The caller owns what it gets, so never the archive's own bytes.
    if (file) return file === opened ? opened.slice() : file
  }
  return withFigExportRuntime(graph, options.ck, async (runtime) => {
    const patched =
      reusable && !hasDeletedComponents(graph)
        ? await writePatchedFigFile(graph, runtime, options)
        : null
    return patched ?? writeWholeFile(graph, runtime, options)
  })
}

async function writeWholeFile(
  source: SceneGraph,
  runtime: FigNodeChangeExportRuntime,
  options: FigFileExtrasOptions
): Promise<Uint8Array> {
  await initCodec()
  const graph = withDeletedComponents(withPagesClosed(withEveryPage(source), source))
  const writer = await FigRecordWriter.create(graph, runtime)
  const nodeChanges = wholeFileRecords(writer)
  const imageNames = nameImagesForFigma(nodeChanges, graph.images)
  const { encode, schemaDeflated } = fileSchema(graph)
  const { blobs } = writer
  const message = {
    type: 'NODE_CHANGES',
    sessionID: 0,
    ackID: 0,
    nodeChanges,
    blobs: blobs.length > 0 ? blobs.map((bytes) => ({ bytes })) : undefined
  }
  const archive: WriteFigArchiveInput = {
    schemaDeflated,
    kiwiData: encode(message),
    ...(await figFileContents(graph, imageNames, options)),
    figKiwiVersion: graph.figKiwiVersion ?? undefined,
    writtenPages: writer.writtenPages()
  }
  return IS_TAURI ? packWithTauri(archive) : packFigArchive(archive)
}

/**
 * The document with all of its pages. Those still in the file it was opened from are read into a
 * copy, so that saving does not load them into the editor; without any, no copy is needed.
 */
function withEveryPage(source: SceneGraph): SceneGraph {
  populateFigInternalPages(source)
  if (!hasPendingReaderPages(source)) return source
  const whole = cloneSceneGraphForFigExport(source)
  populateReaderExport(source, whole)
  return whole
}

/**
 * The document's record, its pages', and then their contents. What layers refer to comes before
 * them: styles and variables, on the hidden page, then that page's own layers.
 */
function wholeFileRecords(writer: FigRecordWriter): FigRecord[] {
  const { graph, ids, canvases, hiddenCanvas, slotContent } = writer
  const records = [writer.documentRecord, ...canvases.map(({ record }) => record)]
  // Every child of a page is numbered after the last one, whichever kind it is.
  const children = new Map<FigCanvas, number>()
  const place = (canvas: FigCanvas, count: number): number => {
    const first = children.get(canvas) ?? 0
    children.set(canvas, first + count)
    return first
  }

  if (hiddenCanvas) {
    const styles = graph.nodesSetting('sharedStyleType')
    ids.assignStyles(styles)
    for (const style of styles)
      records.push(...writer.layer(style, hiddenCanvas.guid, place(hiddenCanvas, 1)))
    const variables = variableRecords(graph, ids, hiddenCanvas.guid, children.get(hiddenCanvas))
    place(hiddenCanvas, variables.length)
    records.push(...variables)
  }

  const hiddenFirst = canvases.toSorted((a, b) => Number(b.hidden) - Number(a.hidden))
  for (const canvas of hiddenFirst)
    for (const layer of canvas.pageId ? graph.getChildren(canvas.pageId) : []) {
      if (layer.internalOnly || layer.sharedStyleType !== null) continue
      records.push(...writer.layer(layer, canvas.guid, place(canvas, 1)))
    }

  if (hiddenCanvas) {
    placeSlotContent(slotContent, hiddenCanvas.guid, place(hiddenCanvas, 0), fractionalPosition)
    records.push(...slotContent)
  }
  return records
}

/**
 * The schema to write a document with. One opened from a `.fig` keeps that file's, which knows
 * types and fields Kalka's own does not and numbers them its own way.
 */
function fileSchema(graph: SceneGraph) {
  const opened = graph.figSchemaDeflated
  if (!opened)
    return {
      encode: (message: object) => getCompiledSchema().encodeMessage(message),
      schemaDeflated: deflateSync(getSchemaBytes())
    }
  const codec = compileSchema(decodeBinarySchema(new ByteBuffer(inflateSync(opened))))
  return {
    encode: (message: object) =>
      (codec as ReturnType<typeof getCompiledSchema>).encodeMessage(message),
    schemaDeflated: opened
  }
}

/** Tauri packs files in its own process, which takes bytes as lists of numbers. */
async function packWithTauri(contents: WriteFigArchiveInput): Promise<Uint8Array> {
  const { invoke } = await import('@tauri-apps/api/core')
  const code = writtenPagesEntries(contents.kiwiData, contents.writtenPages)
  const packed = await invoke<ArrayBuffer>('build_fig_file', {
    schemaDeflated: [...contents.schemaDeflated],
    kiwiData: [...contents.kiwiData],
    thumbnailPng: [...contents.thumbnailPNG],
    metaJson: contents.metaJSON,
    images: [...(contents.images ?? []), ...code].map(({ name, data }) => ({
      name,
      data: [...data]
    })),
    figKiwiVersion: contents.figKiwiVersion,
    canvasComment: FIG_CANVAS_COMMENT
  })
  return new Uint8Array(packed)
}
