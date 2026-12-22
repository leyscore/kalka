import type { NodeChange } from '@kalka/kiwi/fig/codec'

import { startAssembly, type AssemblyState, type DocumentAssemblyOptions } from './assembly'
import { buildPages, readPages } from './page-builder'
import { createArchiveDocumentReader, createDocumentReader } from './read'

/** Builds a document from its records. */
export function materializeDocument(
  changes: readonly NodeChange[],
  blobs: Uint8Array[] = [],
  options: DocumentAssemblyOptions = {}
): AssemblyState {
  const reader = createDocumentReader(changes, options.pageIds)
  const content = readPages(reader, options)
  return buildPages(startAssembly(reader, options), content, { blobs })
}

/** Builds a document from the bytes of a `.fig` file. */
export function materializeFigArchive(
  bytes: ArrayBuffer,
  options: DocumentAssemblyOptions = {}
): AssemblyState {
  const { reader, blobs, fonts, images } = createArchiveDocumentReader(bytes, options.pageIds)
  const content = readPages(reader, options)
  const state = startAssembly(reader, { ...options, images: options.images ?? new Map(images) })
  buildPages(state, content, { blobs })
  state.graph.fonts = fonts
  return state
}
