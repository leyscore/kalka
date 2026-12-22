import type { SceneGraph } from '@kalka/scene-graph'

import type {
  ExportRequest,
  ExportTarget,
  IOContext,
  IOFormatAdapter,
  IOFormatSupport,
  ReadDocumentInput
} from './types'

const EXPORT_SUPPORT = {
  document: 'exportDocument',
  page: 'exportPage',
  selection: 'exportSelection',
  node: 'exportNode'
} as const satisfies Record<ExportTarget['scope'], keyof IOFormatSupport>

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
    return this.#supporting(EXPORT_SUPPORT[scope])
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
    const read = this.findReader(name, mimeType)?.readDocument
    if (!read) throw new Error(`Unsupported document format: ${input.name ?? 'unknown'}`)
    return read(input, context)
  }

  async writeDocument(id: string, graph: SceneGraph, options?: unknown, context?: IOContext) {
    return this.#method(id, 'writeDocument')(graph, options, context)
  }

  async exportContent(id: string, request: ExportRequest, options?: unknown, context?: IOContext) {
    return this.#method(id, 'exportContent')(request, options, context)
  }

  #method<Name extends 'writeDocument' | 'exportContent'>(id: string, name: Name) {
    const method = this.getFormat(id)?.[name]
    if (!method) throw new Error(`Format does not support ${name}: ${id}`)
    return method
  }
}
