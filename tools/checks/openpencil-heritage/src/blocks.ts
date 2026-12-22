/**
 * Finds the blocks of a file copied from OpenPencil.
 *
 * A line found upstream may be there by chance: `if (!node) return null` says nothing of where a
 * file came from, while several lines in the same order in one upstream file do. A block is
 * `MIN_BLOCK_LINES` such lines or more, with at most one line changed, added or removed among
 * them, so an edit in the middle of a copy does not hide it. A copy edited in several places is
 * still found, as blocks that overlap. Imports are left out: they follow from what a file uses.
 */
import { isSourcePath, MIN_LINE_LENGTH, normalizeLine, type SourceFile } from './lines'

export const MIN_BLOCK_LINES = 4

export interface CopiedBlock {
  path: string
  /** Its first line in the file, counted from one. */
  line: number
  /** How many of its lines are upstream's. */
  lines: number
  upstreamPath: string
}

interface CodeLine {
  text: string
  number: number
}

const WHOLE_IMPORT = /^import ['"]|^(?:import|export) .*from ['"]|^(?:pub(?:\([a-z]+\))? )?use .*;$/
const IMPORT_START = /^(?:import|export)(?: type)?(?: \w+,)? \{$|^(?:pub(?:\([a-z]+\))? )?use .*\{$/
const IMPORT_END = /^\}/

/** The lines of a file long enough to compare, without its imports. */
export function codeLines(source: string): CodeLine[] {
  const lines: CodeLine[] = []
  let importing = false
  for (const [index, raw] of source.split('\n').entries()) {
    const text = normalizeLine(raw)
    if (importing) {
      importing = !IMPORT_END.test(text)
      continue
    }
    if (WHOLE_IMPORT.test(text)) continue
    importing = IMPORT_START.test(text)
    if (!importing && text.length >= MIN_LINE_LENGTH) lines.push({ text, number: index + 1 })
  }
  return lines
}

/** Ends an upstream file: equal to no line, so that a block never runs into the next file. */
const FILE_END = -1
/** A line upstream does not have. */
const UNKNOWN = -2

/** A change inside a block, as the lines it takes in the file and upstream. */
const CHANGES = [
  [1, 1],
  [1, 0],
  [0, 1]
] as const

export class UpstreamBlocks {
  readonly #ids = new Map<string, number>()
  /** Every upstream line, file after file. */
  readonly #lines: number[] = [FILE_END]
  /** Where each line is in `#lines`. */
  readonly #places: number[][] = []
  readonly #files: { path: string; end: number }[] = []

  constructor(files: Iterable<SourceFile>) {
    for (const { path, source } of files) {
      if (!isSourcePath(path)) continue
      for (const { text } of codeLines(source)) {
        const id = this.#ids.get(text) ?? this.#ids.size
        this.#ids.set(text, id)
        this.#places[id] ??= []
        this.#places[id].push(this.#lines.length)
        this.#lines.push(id)
      }
      this.#files.push({ path, end: this.#lines.length })
      this.#lines.push(FILE_END)
    }
  }

  /** The blocks of a file copied from upstream, in order; none of them share a line. */
  find({ path, source }: SourceFile): CopiedBlock[] {
    const code = codeLines(source)
    const ids = code.map(({ text }) => this.#ids.get(text) ?? UNKNOWN)
    /** For each line, the longest block it is in: its size, and where the line is upstream. */
    const copied = ids.map(() => ({ size: 0, place: 0 }))
    const mark = (start: number, place: number, length: number, size: number) => {
      for (let offset = 0; offset < length; offset++) {
        if (size > copied[start + offset].size)
          copied[start + offset] = { size, place: place + offset }
      }
    }
    for (const [start, id] of ids.entries()) {
      for (const place of this.#places[id] ?? []) {
        // A run is looked at once, from its first line.
        if (start > 0 && this.#lines[place - 1] === ids[start - 1]) continue
        const length = this.#run(ids, start, place, 1)
        if (length >= MIN_BLOCK_LINES) mark(start, place, length, length)
        for (const [mine, theirs] of CHANGES) {
          if (theirs === 1 && this.#lines[place - 1] === FILE_END) continue
          const end = start - mine - 1
          const endPlace = place - theirs - 1
          const before = this.#run(ids, end, endPlace, -1)
          const size = before + length
          if (before === 0 || size < MIN_BLOCK_LINES) continue
          mark(start, place, length, size)
          mark(end - before + 1, endPlace - before + 1, before, size)
        }
      }
    }
    return this.#join(path, code, copied)
  }

  /** How many lines from here on, forwards or backwards, are upstream's too, within its file. */
  #run(ids: readonly number[], start: number, place: number, step: 1 | -1): number {
    let length = 0
    while (ids[start + length * step] === this.#lines[place + length * step]) length++
    return length
  }

  /** Makes one block of copied lines that follow each other, or stand around a changed one. */
  #join(
    path: string,
    code: readonly CodeLine[],
    copied: readonly { size: number; place: number }[]
  ): CopiedBlock[] {
    const blocks: CopiedBlock[] = []
    let last = Number.NEGATIVE_INFINITY
    let longest = 0
    for (const [index, { size, place }] of copied.entries()) {
      if (size === 0) continue
      let block = blocks.at(-1)
      if (!block || index - last > 2) {
        block = { path, line: code[index].number, lines: 0, upstreamPath: '' }
        blocks.push(block)
        longest = 0
      }
      if (size > longest) {
        longest = size
        block.upstreamPath = this.#pathAt(place)
      }
      block.lines += 1
      last = index
    }
    return blocks
  }

  #pathAt(place: number): string {
    return this.#files.find(({ end }) => place < end)?.path ?? ''
  }
}
