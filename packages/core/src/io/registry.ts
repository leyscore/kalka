import { capitalize } from 'es-toolkit'

import type { SceneGraph } from '@kalka/scene-graph'

import type {
  ExportRequest,
  ExportTarget,
  IOContext,
  IOFormatAdapter,
  IOFormatSupport,
  ReadDocumentInput
} from './types'

/** The file formats an app knows, in the order it lists them. */
export class IORegistry {
  readonly #formats: readonly IOFormatAdapter[]

  constructor(formats: readonly IOFormatAdapter[]) {
    this.#formats = formats
  }

  listFormats(): readonly IOFormatAdapter[] {
    return this.#formats
  }

  listReadableFormats(): IOFormatAdapter[] {
    return this.#supporting('readDocument')
  }

  listWritableFormats(): IOFormatAdapter[] {
    return this.#supporting('writeDocument')
  }

  /** The formats that export this kind of target. */
  listExportFormats(scope: ExportTarget['scope']): IOFormatAdapter[] {
    return this.#supporting(`export${capitalize(scope)}`)
  }

  #supporting(work: keyof IOFormatSupport): IOFormatAdapter[] {
    return this.#formats.filter(({ support }) => support[work])
  }

  getFormat(id: string): IOFormatAdapter | null {
    return this.#formats.find((format) => format.id === id) ?? null
  }

  /** The first format that reads a file with this name or MIME type. */
  findReader(fileName: string, mimeType?: string): IOFormatAdapter | null {
    const readable = this.listReadableFormats()
    return readable.find((format) => format.matchesFile?.(fileName, mimeType)) ?? null
  }

  async readDocument(input: ReadDocumentInput, context?: IOContext) {
    const { name = '', mimeType } = input
    const reader = this.findReader(name, mimeType)
    if (!reader?.readDocument)
      throw new Error(`Unsupported document format: ${input.name ?? 'unknown'}`)
    return reader.readDocument(input, context)
  }

  async writeDocument(id: string, graph: SceneGraph, options?: unknown, context?: IOContext) {
    const format = this.getFormat(id)
    if (!format?.writeDocument) throw unsupported('writeDocument', id)
    return format.writeDocument(graph, options, context)
  }

  async exportContent(id: string, request: ExportRequest, options?: unknown, context?: IOContext) {
    const format = this.getFormat(id)
    if (!format?.exportContent) throw unsupported('exportContent', id)
    return format.exportContent(request, options, context)
  }
}

function unsupported(work: string, id: string): Error {
  return new Error(`Format does not support ${work}: ${id}`)
}
