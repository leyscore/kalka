import type { FontVariation } from '@kalka/scene-graph'

import type { FontLoadedSource } from './sources'
import { namedInstanceVariations } from './variation'

/** What is loaded for one style of a family. */
interface LoadedStyle {
  data: ArrayBuffer
  source: FontLoadedSource
  /** Files drawn beside `data`: its other scripts, and the ones it took the place of. */
  others: ArrayBuffer[]
  /** The characters a downloaded file was asked for; null when the file is the whole font. */
  covered: Set<string> | null
}

/** The font files loaded so far, by family and style. */
export class LoadedFaces {
  readonly #families = new Map<string, Map<string, LoadedStyle>>()
  readonly #variations = new WeakMap<ArrayBuffer, Map<string, FontVariation[] | null>>()

  get(family: string, style: string): LoadedStyle | undefined {
    return this.#families.get(family)?.get(style)
  }

  hasFamily(family: string): boolean {
    return this.#families.has(family)
  }

  /** Every file with the family it draws, a style's main one first. */
  *files(): Generator<[family: string, data: ArrayBuffer]> {
    for (const [family, styles] of this.#families) {
      for (const { data, others } of styles.values()) {
        yield [family, data]
        for (const other of others) yield [family, other]
      }
    }
  }

  /** Makes `data` the main file of a style, and returns the one it takes the place of. */
  set(
    family: string,
    style: string,
    data: ArrayBuffer,
    source: FontLoadedSource
  ): ArrayBuffer | null {
    const face = this.get(family, style)
    if (!face) {
      const styles = this.#families.get(family) ?? new Map<string, LoadedStyle>()
      this.#families.set(family, styles.set(style, { data, source, others: [], covered: null }))
      return null
    }
    const replaced = face.data === data ? null : face.data
    Object.assign(face, { data, source })
    if (replaced) this.addOther(family, style, replaced)
    return replaced
  }

  /** Keeps a file beside a style's main one; false when it was there. */
  addOther(family: string, style: string, data: ArrayBuffer): boolean {
    const face = this.get(family, style)
    if (!face || face.others.includes(data)) return false
    face.others.push(data)
    return true
  }

  /** Notes the characters a downloaded file was asked for, beside those of earlier ones. */
  cover(family: string, style: string, characters: Iterable<string>): void {
    const face = this.get(family, style)
    if (face) face.covered = new Set([...(face.covered ?? []), ...characters])
  }

  /** Takes a style's main file as drawing every character it is asked for. */
  uncover(family: string, style: string): void {
    const face = this.get(family, style)
    if (face) face.covered = null
  }

  /** Whether a style came as a file for some characters only, without all of `characters`. */
  lacks(family: string, style: string, characters: Iterable<string>): boolean {
    const covered = this.get(family, style)?.covered
    return !!covered && Array.from(characters).some((character) => !covered.has(character))
  }

  /** The axis values that draw `style` with its loaded variable font; null for a static one. */
  variations(family: string, style: string): FontVariation[] | null {
    const data = this.get(family, style)?.data
    if (!data) return null
    const known = this.#variations.get(data) ?? new Map<string, FontVariation[] | null>()
    this.#variations.set(data, known)
    const variations = known.get(style)
    if (variations !== undefined) return variations
    const read = namedInstanceVariations(data, style)
    known.set(style, read)
    return read
  }
}
