import type { CharacterStyleOverride, SceneNode, StyleRun } from '@kalka/scene-graph'

/** Characters and the styles of parts of them, as a text layer has them. */
export type StyledText = Pick<SceneNode, 'text' | 'styleRuns'>

/** The characters from `start` up to `end`. */
export interface CharacterRange {
  start: number
  end: number
}

/** A stretch of text whose characters all have the same style, empty where no run covers it. */
interface Stretch extends CharacterRange {
  style: CharacterStyleOverride
}

/**
 * The text cut wherever a run begins or ends, and at the ends of `cuts`. Where runs overlap, a later one
 * wins for the fields it sets.
 */
function stretches({ text, styleRuns: runs }: StyledText, cuts: CharacterRange): Stretch[] {
  const textLength = text.length
  const edges = new Set([0, textLength, cuts.start, cuts.end])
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

/** The runs of a text once `look` is set on some of its characters. */
export function styledRange(
  styled: StyledText,
  range: CharacterRange,
  look: CharacterStyleOverride
): StyleRun[] {
  const isInside = ({ start, end }: Stretch) => start >= range.start && end <= range.end
  const pieces = stretches(styled, range).map((piece) =>
    isInside(piece) ? { ...piece, style: { ...piece.style, ...look } } : piece
  )
  return toRuns(pieces)
}

/**
 * A text with some of its characters, or all of them, replaced by others. Those take the style of
 * the first one they replace, as a word typed over a selection does, or of the one before them at
 * the end of the text.
 */
export function replacedCharacters(
  styled: StyledText,
  inserted: string,
  range: CharacterRange = { start: 0, end: styled.text.length }
): StyledText {
  const { text } = styled
  const { start, end } = range
  const pieces = stretches(styled, range)
  const followed = Math.min(start, text.length - 1)
  const model = pieces.find((piece) => followed >= piece.start && followed < piece.end)
  const shift = inserted.length - (end - start)
  const styleRuns = toRuns([
    ...pieces.filter((piece) => piece.end <= start),
    { start, end: start + inserted.length, style: { ...model?.style } },
    ...pieces
      .filter((piece) => piece.start >= end)
      .map((piece) => ({ ...piece, start: piece.start + shift, end: piece.end + shift }))
  ])
  return { text: text.slice(0, start) + inserted + text.slice(end), styleRuns }
}
