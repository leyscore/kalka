import type { CharacterStyleOverride, StyleRun } from '@kalka/scene-graph'

/** A stretch of text whose characters all have the same style, empty where no run covers it. */
interface Stretch {
  start: number
  end: number
  style: CharacterStyleOverride
}

/**
 * The text cut wherever a run begins or ends, and at `cuts`. Where runs overlap, a later one
 * wins for the fields it sets.
 */
function stretches(runs: StyleRun[], textLength: number, ...cuts: number[]): Stretch[] {
  const edges = new Set([0, textLength, ...cuts])
  for (const { start, length } of runs) edges.add(start).add(start + length)
  const inside = [...edges]
    .filter((edge) => edge >= 0 && edge <= textLength)
    .toSorted((a, b) => a - b)
  return inside.slice(1).map((end, index) => {
    const start = inside[index]
    const covering = runs.filter((run) => run.start <= start && run.start + run.length >= end)
    return { start, end, style: Object.assign({}, ...covering.map((run) => run.style)) }
  })
}

function sameStyle(a: CharacterStyleOverride, b: CharacterStyleOverride): boolean {
  const fields = Object.entries(a)
  return (
    fields.length === Object.keys(b).length &&
    fields.every(([field, value]) => Object.hasOwn(b, field) && Reflect.get(b, field) === value)
  )
}

/** The runs of these stretches: none where there is no style, one where neighbours share it. */
function toRuns(pieces: Stretch[]): StyleRun[] {
  const runs: StyleRun[] = []
  for (const { start, end, style } of pieces) {
    if (start === end || Object.keys(style).length === 0) continue
    const last = runs.at(-1)
    if (last && last.start + last.length === start && sameStyle(last.style, style)) {
      last.length = end - last.start
    } else {
      runs.push({ start, length: end - start, style })
    }
  }
  return runs
}

/** The runs after `patch` is set on the characters from `start` to `end`. */
export function applyStyleToRange(
  runs: StyleRun[],
  start: number,
  end: number,
  patch: CharacterStyleOverride,
  textLength: number
): StyleRun[] {
  const pieces = stretches(runs, textLength, start, end)
  return toRuns(
    pieces.map((piece) =>
      piece.start >= start && piece.end <= end
        ? { ...piece, style: { ...piece.style, ...patch } }
        : piece
    )
  )
}

/**
 * The runs after the characters from `start` to `end` are replaced by `insertLength` others.
 * Those take the style of the first one they replace, as a word typed over a selection does, or
 * of the one before them at the end of the text.
 */
export function replaceRangeInRuns(
  runs: StyleRun[],
  start: number,
  end: number,
  insertLength: number,
  textLength: number
): StyleRun[] {
  const pieces = stretches(runs, textLength, start, end)
  const followed = Math.min(start, textLength - 1)
  const style = pieces.find((piece) => followed >= piece.start && followed < piece.end)?.style ?? {}
  const shift = insertLength - (end - start)
  return toRuns([
    ...pieces.filter((piece) => piece.end <= start),
    { start, end: start + insertLength, style: { ...style } },
    ...pieces
      .filter((piece) => piece.start >= end)
      .map((piece) => ({ ...piece, start: piece.start + shift, end: piece.end + shift }))
  ])
}
