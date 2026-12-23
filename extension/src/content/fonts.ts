// Puts the fonts a copy uses inside it. Kalka lays a paste out on its own page, and a site's font
// files usually refuse other sites, so a copy that only links them would be measured, and drawn,
// in a fallback font. The page itself may read them: the copy carries them as data URLs.
import { dataURLs, type ReadFiles } from './data-url'

/** What tells a font face from the others: its family, weight, style, width and characters. */
function faceKey({ family, weight, style, stretch, unicodeRange }: FontFace): string {
  return [family.replace(/^["']|["']$/g, ''), weight, style, stretch, unicodeRange].join('|')
}

/** The face an `@font-face` rule declares, written the way the browser writes the page's own. */
function declaredFace(rule: string): string | null {
  const said = (name: string) =>
    new RegExp(`[{;\\s]${name}\\s*:\\s*([^;}]+)`).exec(rule)?.[1]?.trim()
  const family = said('font-family')
  if (!family) return null
  try {
    return faceKey(
      new FontFace(family.replace(/^["']|["']$/g, ''), 'local("")', {
        weight: said('font-weight') ?? 'normal',
        style: said('font-style') ?? 'normal',
        stretch: said('font-stretch') ?? 'normal',
        unicodeRange: said('unicode-range') ?? 'U+0-10FFFF'
      })
    )
  } catch {
    return null
  }
}

/**
 * The font files the page draws with, among those a copy links: only these come along. The browser
 * does not list among a page's files the ones a style sheet of another site loads, as Google Fonts
 * does, so the faces the page has loaded are asked as well.
 */
function drawnFiles(html: string): string[] {
  const files = new Set(performance.getEntriesByType('resource').map((entry) => entry.name))
  const loaded = new Set(
    [...document.fonts].filter((face) => face.status === 'loaded').map(faceKey)
  )
  const drawn = new Set<string>()
  for (const [style] of html.matchAll(/<style>[\s\S]*?<\/style>/g))
    for (const [rule] of style.matchAll(FACE_RULE)) {
      const urls = [...rule.matchAll(FONT_URL)].flatMap(([, , url]) => url ?? [])
      const listed = urls.filter((url) => files.has(url))
      // A browser draws a face with the first of its files that it can read.
      const [first] = urls
      const face = listed.length === 0 && first ? declaredFace(rule) : null
      for (const url of face && first && loaded.has(face) ? [first] : listed) drawn.add(url)
    }
  return [...drawn]
}

/** Fonts larger than this stay links: a copy is meant to fit in the clipboard. */
const MAX_FONT_BYTES = 1_500_000

const FONT_URL = /url\((["']?)(https?:[^"')]+)\1\)/g

const FACE_RULE = /@font-face\s*\{[^}]*\}/g

/**
 * The files the `@font-face` rules of a copy's `<style>` blocks link. A font service names its
 * files without an extension, so the rule, not the name, says a file is a font.
 */
export function fontURLs(html: string): Set<string> {
  const urls = new Set<string>()
  for (const [style] of html.matchAll(/<style>[\s\S]*?<\/style>/g))
    for (const [rule] of style.matchAll(FACE_RULE))
      for (const match of rule.matchAll(FONT_URL)) if (match[2]) urls.add(match[2])
  return urls
}

/**
 * Replaces the links to the font files the page draws with the files themselves, in the
 * `@font-face` rules of the copy's `<style>` blocks only. A font neither the page nor `read`
 * can fetch again stays a link.
 */
export async function inlineFonts(html: string, read?: ReadFiles): Promise<string> {
  const urls = drawnFiles(html)
  if (urls.length === 0) return html
  const files = await dataURLs(urls, MAX_FONT_BYTES, read)
  return html.replace(/<style>[\s\S]*?<\/style>/g, (style) =>
    style.replace(FACE_RULE, (rule) =>
      rule.replace(FONT_URL, (match, quote: string, url: string) => {
        const data = files.get(url)
        return data ? `url(${quote}${data}${quote})` : match
      })
    )
  )
}
