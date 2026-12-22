import type { DesignElement } from '../types'

/**
 * Elements that show something from elsewhere, or that a script draws. A design loads and runs
 * nothing, yet the room they take is part of the page: they stay in it, empty.
 */
export const EMBED_TAGS: ReadonlySet<string> = new Set(['canvas', 'embed', 'iframe', 'object'])

const LOADING_ATTRIBUTES = new Set(['src', 'srcdoc', 'data', 'type', 'classid', 'code'])

/** Whether an attribute of an embedded element names what it is to load. */
export const isLoadingAttribute = (name: string): boolean =>
  LOADING_ATTRIBUTES.has(name.toLowerCase())

/** The tag to hold the room of an embedded element: a browser draws no `<embed>` with no file. */
export const heldTag = (tag: string): string => (tag === 'embed' ? 'object' : tag)

/** What a browser makes of a size in an attribute; the one it has without for none. */
function side(value: string | null | undefined, otherwise: number): string {
  const size = value?.trim() ?? ''
  if (/^\d+(?:\.\d+)?%$/.test(size)) return size
  const pixels = Number.parseFloat(size)
  return `${Number.isFinite(pixels) && pixels >= 0 ? pixels : otherwise}px`
}

/**
 * The style sheet that gives embedded elements the size their attributes ask for, which any rule
 * of the page wins over. An `<iframe>` has its own; the others lose it with what they show.
 */
export function embedSheet(
  elements: Iterable<{ tag: string; attribute: (name: string) => string | null | undefined }>
): string {
  const rules = new Set<string>()
  for (const { tag, attribute } of elements) {
    if (tag === 'iframe' || !EMBED_TAGS.has(tag)) continue
    const [width, height] = [side(attribute('width'), 300), side(attribute('height'), 150)]
    const written = ['width', 'height']
      .map((name) => {
        const value = attribute(name)
        return value == null ? `:not([${name}])` : `[${name}=${JSON.stringify(value)}]`
      })
      .join('')
    // A picture keeps its proportions when the page gives it only one side.
    const size =
      tag === 'canvas'
        ? `aspect-ratio:${Number.parseFloat(width)}/${Number.parseFloat(height)}`
        : `height:${height}`
    rules.add(`:where(${heldTag(tag)}${written}){display:inline-block;width:${width};${size}}`)
  }
  return [...rules].join('')
}

/**
 * {@link embedSheet} for the elements of a design document. Where one is measured scripts are on,
 * and a browser sizes a `<canvas>` itself.
 */
export const designEmbedSheet = (elements: readonly DesignElement[]): string =>
  embedSheet(
    elements
      .filter(({ tagName }) => tagName !== 'canvas')
      .map(({ tagName, attrs }) => ({ tag: tagName, attribute: (name) => attrs[name] }))
  )
