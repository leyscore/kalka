import { StateEffect, StateField, type ChangeDesc } from '@codemirror/state'

import { relinks } from './links'
import { movedBlocks, moveOf, type MovedBlock } from './moves'
import type { TextRange } from './syntax'

/**
 * Code left as written though its layer changed on the canvas: an attribute whose value is an
 * expression (`value`, with what the canvas would write, such as `w={100}`), or children that
 * could not move into the layers' new order (`order`).
 */
export type StaleCode = TextRange & ({ kind: 'value'; value: string } | { kind: 'order' })

export const markStale = StateEffect.define<readonly StaleCode[]>()

function follow(
  stale: StaleCode,
  moved: readonly MovedBlock[],
  changes: ChangeDesc
): StaleCode | null {
  const by = moveOf(moved, stale)
  if (by !== null) return { ...stale, from: stale.from + by, to: stale.to + by }
  // An edit of the code itself answers for the difference.
  if (changes.touchesRange(stale.from, stale.to)) return null
  return { ...stale, from: changes.mapPos(stale.from, 1), to: changes.mapPos(stale.to, -1) }
}

/** The stale code marked so far, until the person edits it or the code is linked again. */
export const staleCode = StateField.define<readonly StaleCode[]>({
  create: () => [],
  update(current, { changes, docChanged, effects }) {
    if (effects.some(relinks)) return []
    let stale = current
    if (docChanged && stale.length > 0) {
      const moved = movedBlocks(effects)
      stale = stale.flatMap((range) => follow(range, moved, changes) ?? [])
    }
    for (const effect of effects) {
      if (!effect.is(markStale)) continue
      const marked = new Set(effect.value.map(({ from }) => from))
      stale = [...stale.filter(({ from }) => !marked.has(from)), ...effect.value]
    }
    return stale
  }
})
