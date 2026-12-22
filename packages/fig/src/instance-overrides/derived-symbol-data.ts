import { savedTextLayout } from '#fig/node-change/derived-text/data'
import { pick, pickBy } from 'es-toolkit/object'

import type { InstanceOccurrence } from './occurrence/types'
import type { DerivedSymbolOverride } from './types'

const TEXT_SHAPE = ['fontSize', 'lineHeight', 'letterSpacing'] as const
const BOUNDS = ['size', 'transform', 'fillGeometry', 'strokeGeometry', 'vectorData'] as const

/** Puts what Figma worked out for a layer on it. None of it is a change someone made. */
export function applyDerivedEntry(layer: InstanceOccurrence, entry: DerivedSymbolOverride): void {
  const derivedTextData = savedTextLayout(entry)
  const saved = structuredClone({
    ...pickBy(pick(entry, TEXT_SHAPE), (value) => value !== undefined),
    ...pickBy(pick(entry, BOUNDS), Boolean),
    ...(derivedTextData && { derivedTextData })
  })
  Object.assign(layer.properties, saved)
  if (entry.size) layer.derivedSize = { ...entry.size }
}
