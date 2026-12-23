// Puts inside a copy the icons it draws from a sprite in a file of its own, as in
// `<use href="/icons.svg#search">`. A browser draws these only from the page's own site, so in
// Kalka they would draw nothing.
import { svgReferences } from './capture'
import type { ReadFiles } from './data-url'

/** A `<use>` that names a part of another file, with what stands before and after its link. */
const FILE_USE = /<use\b([^>]*?)\s(?:xlink:)?href="([^"#]+)#([^"]+)"([^>]*)>/g

const PREFIX = 'kalka-sprite-'

async function fileText(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { credentials: 'omit' })
    return response.ok ? await response.text() : null
  } catch {
    return null
  }
}

async function readSprites(urls: string[], read?: ReadFiles): Promise<Map<string, Document>> {
  const texts = new Map<string, string>()
  await Promise.all(
    urls.map(async (url) => {
      const text = await fileText(url)
      if (text) texts.set(url, text)
    })
  )
  const refused = urls.filter((url) => !texts.has(url))
  if (read && refused.length > 0)
    for (const [url, text] of Object.entries(await read(refused, 'text').catch(() => ({}))))
      texts.set(url, text)
  const parser = new DOMParser()
  return new Map(
    [...texts].map(([url, text]) => [url, parser.parseFromString(text, 'image/svg+xml')])
  )
}

/** An element's markup under ids of its own: one of the page's rules may be about the same id. */
function renamed(element: Element, ids: readonly string[]): string {
  const clone = document.importNode(element, true)
  // Neither a script nor a handler of the file comes along.
  for (const script of clone.querySelectorAll('script, foreignObject')) script.remove()
  for (const each of [clone, ...clone.querySelectorAll('*')])
    for (const name of each.getAttributeNames()) if (/^on/i.test(name)) each.removeAttribute(name)
  let markup = clone.outerHTML
  for (const id of ids)
    markup = markup
      .replaceAll(`id="${id}"`, `id="${PREFIX}${id}"`)
      .replaceAll(`href="#${id}"`, `href="#${PREFIX}${id}"`)
      .replaceAll(`url(#${id})`, `url(#${PREFIX}${id})`)
  return markup
}

/** A part of a sprite and what it refers to there in turn, such as a gradient. */
function part(sprite: Document, id: string): string | null {
  const found = new Map<string, Element>()
  const pending = [id]
  for (let next = pending.shift(); next !== undefined; next = pending.shift()) {
    const element = found.has(next) ? null : sprite.getElementById(next)
    if (!element) continue
    found.set(next, element)
    pending.push(...svgReferences(element.outerHTML))
  }
  if (!found.has(id)) return null
  const parts = [...found.values()]
  const outer = parts.filter(
    (each) => !parts.some((other) => other !== each && other.contains(each))
  )
  return outer.map((each) => renamed(each, [...found.keys()])).join('')
}

/** Replaces each link to a part of a sprite file with the part itself, beside the `<use>`. */
export async function inlineSprites(html: string, read?: ReadFiles): Promise<string> {
  const address = (link: string) => new URL(link.replaceAll('&amp;', '&'), document.baseURI).href
  const urls = new Set(
    [...html.matchAll(FILE_USE)].flatMap(([, , link]) => (link ? address(link) : []))
  )
  if (urls.size === 0) return html
  const sprites = await readSprites([...urls], read)
  return html.replace(
    FILE_USE,
    (match, before: string, link: string, id: string, after: string) => {
      const sprite = sprites.get(address(link))
      const markup = sprite ? part(sprite, id) : null
      if (!markup) return match
      return `<defs>${markup}</defs><use${before} href="#${PREFIX}${id}"${after}>`
    }
  )
}
