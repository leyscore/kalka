import valueParser, { type FunctionNode, type Node } from 'postcss-value-parser'

import type { GridTrack } from '../types'
import { parseCSSNumber, splitAtCommas } from './values'

/** As many tracks as one `repeat()` may write, since a slip of the keyboard can ask for millions. */
const LONGEST_REPEAT = 100

/** What a size becomes that a grid track cannot hold: its content decides, where 0 would hide it. */
const AUTO: Readonly<GridTrack> = { sizing: 'AUTO', value: 0 }

function trackFromWord(word: string): GridTrack {
  const size = valueParser.unit(word)
  if (size && /^fr$/i.test(size.unit)) return { sizing: 'FR', value: Number(size.number) || 1 }
  const value = parseCSSNumber(word)
  return value === null ? { ...AUTO } : { sizing: 'FIXED', value }
}

/** `auto-fill` and `auto-fit` depend on the size of the grid, so they count as one auto track. */
function repeatedTracks([times = [], ...pattern]: Node[][]): GridTrack[] {
  const word = times.find(({ type }) => type === 'word')
  const count = Number(word?.value)
  if (!Number.isInteger(count) || count < 1) return [{ ...AUTO }]
  const tracks: GridTrack[] = []
  for (let left = Math.min(count, LONGEST_REPEAT); left > 0; left--) {
    tracks.push(...pattern.flatMap(readTracks))
  }
  return tracks
}

function tracksFromFunction({ value, nodes }: FunctionNode): GridTrack[] {
  const args = splitAtCommas(nodes)
  const name = value.toLowerCase()
  if (name === 'repeat') return repeatedTracks(args)
  // A track grows up to its maximum: `minmax(0, 1fr)` is the usual way to write `1fr`.
  if (name === 'minmax') return readTracks(args.at(1) ?? [])
  return [{ ...AUTO }]
}

function readTracks(nodes: readonly Node[]): GridTrack[] {
  const tracks: GridTrack[] = []
  for (const node of nodes) {
    if (node.type === 'word') tracks.push(trackFromWord(node.value))
    if (node.type === 'function') tracks.push(...tracksFromFunction(node))
  }
  return tracks
}

/** Reads `grid-template-columns` or `-rows`, such as `repeat(3, minmax(0, 1fr)) 120px auto`. */
export function parseCSSGridTracks(value: string): GridTrack[] {
  return readTracks(valueParser(value).nodes)
}
