const PLACEHOLDER = /\{([a-z]\w*)\}/gi

/** The names between braces that the app replaces, in alphabetical order. */
export function placeholdersIn(message: string): string[] {
  return [...message.matchAll(PLACEHOLDER)].map(([, name = '']) => name).sort()
}

/** Whether readers see Latin letters among Chinese or Japanese; placeholders are not seen. */
export function mixesScripts(message: string): boolean {
  const seen = message.replaceAll(PLACEHOLDER, '')
  return (
    /\p{Script=Latin}/u.test(seen) &&
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(seen)
  )
}

/** Whether two messages read the same, whatever their spaces and character variants. */
export function readsTheSame(one: string, other: string): boolean {
  const [first, second] = [one, other].map((text) =>
    text.normalize('NFKC').replaceAll(/\s+/g, ' ').trim()
  )
  return first === second
}
