import type { NodeChange, StyleReference } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'

import { recordWithOverrides } from '../instance-overrides/types'

/** The fields that name a style, on a layer, on what an instance changes, and on a text's ranges. */
export const STYLE_REFERENCE_FIELDS = [
  'styleIdForFill',
  'styleIdForStrokeFill',
  'styleIdForText',
  'styleIdForEffect',
  'styleIdForGrid'
] as const

/** The styles a layer needs, of those the file has. */
export function styleDependencies(
  layer: NodeChange,
  resolve: (reference: StyleReference) => string | undefined,
  available: ReadonlySet<string>
): Set<string> {
  const styles = new Set<string>()
  for (const part of recordWithOverrides(layer)) {
    const ranges = part.textData?.styleOverrideTable ?? []
    for (const styled of [part, ...ranges])
      for (const field of STYLE_REFERENCE_FIELDS) {
        const reference = styled[field]
        const id = reference?.guid ? guidToString(reference.guid) : reference && resolve(reference)
        if (id && available.has(id)) styles.add(id)
      }
  }
  return styles
}
