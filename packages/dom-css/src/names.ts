import { pascalCase } from 'es-toolkit/string'

/** How `claimName` numbers a clash, and which names it treats as the same one. */
interface ClaimRules {
  separator?: string
  /** File names on a case-insensitive disk clash whatever their case, for example. */
  key?: (name: string) => string
}

/** Reserves `base` in `taken`; when someone holds it, the first of `base2`, `base3`… left. */
export function claimName(base: string, taken: Set<string>, rules: ClaimRules = {}): string {
  const { separator = '', key = String } = rules
  let candidate = base
  let copy = 1
  while (taken.has(key(candidate))) {
    copy += 1
    candidate = `${base}${separator}${copy}`
  }
  taken.add(key(candidate))
  return candidate
}

/** `text` as a PascalCase JavaScript identifier; `fallback` leads where it could not start one. */
export function identifierName(text: string, fallback: string): string {
  const words = pascalCase(text).replaceAll(/\P{ID_Continue}/gu, '')
  return /^\p{ID_Start}/u.test(words) ? words : fallback + words
}
