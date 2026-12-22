import { buildFigKiwi } from '@kalka/kiwi/fig/container'
import { parseFigKiwiContainer, type FigKiwiPayload } from '@kalka/kiwi/fig/parse'

/** A `fig-kiwi` payload apart from any archive, which old files are the whole of. */
export interface FigContainerDocument extends Omit<FigKiwiPayload, 'version'> {
  /** Where it was read from. */
  source?: { bytes: Uint8Array; fileName?: string }
}

export function readFigContainer(
  bytes: Uint8Array,
  { fileName }: { fileName?: string } = {}
): FigContainerDocument {
  const payload = parseFigKiwiContainer(bytes)
  if (!payload) throw new Error('Invalid fig-kiwi container')
  const { schemaDeflated, dataRaw } = payload
  return { schemaDeflated, dataRaw, source: { bytes, fileName } }
}

export function writeFigContainer(
  { schemaDeflated, dataRaw }: FigContainerDocument,
  { version }: { version?: number } = {}
): Uint8Array {
  return buildFigKiwi(schemaDeflated, dataRaw, version)
}
