/** The parts of HTML syntax every serializer here needs: escaping, class lists, void tags. */

const TEXT_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }

/** HTML has no null character, so a text that holds one is written without it. */
export function escapeText(text: string): string {
  const written = text.includes('\0') ? text.replaceAll('\0', '') : text
  return written.replaceAll(/[&<>]/g, (character) => TEXT_ESCAPES[character])
}

/** Escapes a value to go between double quotes. */
export function escapeAttribute(value: string): string {
  return escapeText(value).replaceAll('"', '&quot;')
}

const VOID_TAGS = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(' ')
)

/** Whether HTML gives the tag no content and no end tag. */
export const isVoidTag = (tagName: string) => VOID_TAGS.has(tagName.toLowerCase())

/** The words of a space-separated attribute such as `class`, by HTML's own idea of a space. */
export const attributeWords = (value: string | undefined): string[] =>
  value?.match(/[^ \t\n\f\r]+/g) ?? []

/** Class lists put together as one; undefined when no class is left to write. */
export const joinClasses = (...lists: (string | undefined)[]): string | undefined =>
  lists.flatMap(attributeWords).join(' ') || undefined

/** Attributes that say something without a value, such as `open` on a `<details>`. */
const FLAGS = new Set(
  attributeWords(
    'open hidden disabled checked selected readonly required multiple inert popover controls ' +
      'autoplay loop muted playsinline autofocus novalidate formnovalidate allowfullscreen ' +
      'reversed default itemscope download'
  )
)

export const isFlag = (name: string): boolean => FLAGS.has(name)
