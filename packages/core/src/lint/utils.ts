import { compact } from 'es-toolkit/array'

const DEFAULT_NAME =
  /^(?:component|ellipse|frame|group|instance|line|polygon|rectangle|section|slice|star|text|vector)\s*\d*$/i

/** Whether a layer still has the name its type gave it, such as "Frame 12". */
export function isDefaultName(name: string): boolean {
  return DEFAULT_NAME.test(name)
}

/**
 * Lowercase words of a layer name, split at separators, camelCase humps and digits, so names are
 * matched by whole words: "IconButton2" is `icon`, `button`, `2`, and "Rectangle" has no `cta`.
 */
export function nameWords(name: string): string[] {
  const spaced = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([a-z])(\d)/gi, '$1 $2')
  return compact(spaced.toLowerCase().split(/[^a-z\d]+/))
}

/** The candidate closest to `value`; the larger one when two are as close. */
export function nearestValue(value: number, candidates: readonly number[]): number | null {
  let nearest: number | null = null
  let gap = Number.POSITIVE_INFINITY
  for (const candidate of candidates) {
    const distance = Math.abs(candidate - value)
    if (nearest !== null && (distance > gap || (distance === gap && candidate <= nearest))) continue
    nearest = candidate
    gap = distance
  }
  return nearest
}
