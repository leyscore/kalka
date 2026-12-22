import type { SceneGraph } from '@kalka/scene-graph'

import type { ExportRequest, ExportResult, IOContext, IOFormatAdapter } from './types'

/** What a format writes: the main file, or that with the files and warnings that go with it. */
type Written = ExportResult['data'] | Pick<ExportResult, 'data' | 'assets' | 'warnings'>

type Facts<Id extends string> = Pick<IOFormatAdapter<Id>, 'id' | 'label' | 'role' | 'category'>

interface FormatDefinition<Id extends string, Options> extends Facts<Id> {
  /** The file extension, and the MIME types, the one it is written with first. */
  file: [extension: string, mimeType: string, ...otherMimeTypes: string[]]
  /** A MIME type that is enough to read a file as this format, whatever its name. */
  readsMimeType?: string
  read?: (data: Uint8Array) => SceneGraph | Promise<SceneGraph>
  write?: (graph: SceneGraph, options: Options, context: IOContext) => Written | Promise<Written>
  /** Writes part of a document: null, or no text, when there is nothing in it to write. */
  export?: (
    request: ExportRequest,
    options: Options,
    context: IOContext
  ) => Written | null | Promise<Written | null>
  /** What it exports: any part of a document unless this says only layers. */
  exports?: 'layers'
  /** The settings an export takes, of those that the export panel can show; none unless set. */
  settings?: IOFormatAdapter['exportOptions']
}

/**
 * Makes a format from what it is and the functions that do its work. What it supports follows from
 * which of them it has, and every file it writes says the same extension and MIME type.
 */
export function defineFormat<Id extends string, Options extends object = object>(
  definition: FormatDefinition<Id, Partial<Options>>
): IOFormatAdapter<Id> {
  const { id, label, role, category, read, write, export: exportPart } = definition
  const [extension, ...mimeTypes] = definition.file
  const [mimeType] = mimeTypes

  const finish = (written: Written): ExportResult => {
    const isData = typeof written === 'string' || written instanceof Uint8Array
    const file = isData ? { data: written } : written
    const result: ExportResult = { format: id, mimeType, extension, ...file }
    if (typeof file.data === 'string') result.encoding = 'utf8'
    return result
  }

  const format: IOFormatAdapter<Id> = {
    id,
    label,
    role,
    category,
    extensions: [extension],
    mimeTypes,
    support: {}
  }
  if (read) {
    format.support.readDocument = true
    format.matchesFile = (name, type) =>
      name.toLowerCase().endsWith(`.${extension}`) ||
      (type !== undefined && type === definition.readsMimeType)
    format.readDocument = async ({ data }) => ({ graph: await read(data), sourceFormat: id })
  }
  if (write) {
    format.support.writeDocument = true
    format.writeDocument = async (graph, options, context) =>
      finish(await write(graph, options ?? {}, context ?? {}))
  }
  if (exportPart) {
    const everything = definition.exports !== 'layers'
    if (everything) Object.assign(format.support, { exportDocument: true, exportPage: true })
    Object.assign(format.support, { exportSelection: true, exportNode: true })
    format.exportOptions = { scale: false, quality: false, ...definition.settings }
    format.exportContent = async (request, options, context) => {
      const written = await exportPart(request, options ?? {}, context ?? {})
      if (!written) throw nothingToExport()
      return finish(written)
    }
  }
  return format
}

export function nothingToExport(): Error {
  return new Error('Nothing to export')
}
