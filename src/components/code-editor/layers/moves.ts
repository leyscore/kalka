import { StateEffect, type ChangeDesc } from '@codemirror/state'

import type { TextRange } from './syntax'

/** A block of text a reorder moved: its range before, and where it starts after. */
export interface MovedBlock extends TextRange {
  newFrom: number
}

/** Tells the positions kept inside moved blocks to go with their text. */
export const blocksMoved = StateEffect.define<readonly MovedBlock[]>()

/** The blocks a transaction's effects say it moved. */
export function movedBlocks(effects: ReadonlyArray<StateEffect<unknown>>): MovedBlock[] {
  return effects.flatMap((effect) => (effect.is(blocksMoved) ? effect.value : []))
}

/** How far a range goes with the block that holds it; `null` when none does. */
export function moveOf(moved: readonly MovedBlock[], range: TextRange): number | null {
  const block = moved.find(({ from, to }) => from <= range.from && range.to <= to)
  return block ? block.newFrom - block.from : null
}

/** Where a position lands: with the block that holds it, else as the edit maps it. */
export function followMove(moved: readonly MovedBlock[], changes: ChangeDesc, pos: number): number {
  const by = moveOf(moved, { from: pos, to: pos })
  return by === null ? changes.mapPos(pos, 1) : pos + by
}
