/** Words that say what kind of frame a screen is, and nothing of the page it draws. */
export const KIND_OF_FRAME = /\b(?:page|screen|desktop|ecran|web)\b/g

/** Lowercase words, without the accents of Latin letters, which other alphabets need. */
export const wordsOf = (name: string) =>
  name
    .normalize('NFKD')
    .replaceAll(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()

/** A name as an address or an `id` has it. */
export function slugOf(name: string): string {
  const words = wordsOf(name)
  const own = words.replaceAll(KIND_OF_FRAME, ' ').trim() || words
  return own.split(/ +/).join('-') || 'page'
}

/** The slug, numbered when something has it already. */
export function freeSlug(base: string, taken: Set<string>): string {
  let slug = base
  for (let copy = 2; taken.has(slug); copy++) slug = `${base}-${copy}`
  taken.add(slug)
  return slug
}

/** What is left of a slug in plain letters: `page` for one in another alphabet. */
export const latinSlug = (slug: string) =>
  slug
    .replaceAll(/[^a-z0-9-]/g, '')
    .replaceAll(/-{2,}/g, '-')
    .replaceAll(/^-|-$/g, '') || 'page'
