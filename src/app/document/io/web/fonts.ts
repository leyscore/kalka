import { compact } from 'es-toolkit/array'

import { fontFileFormat } from '@kalka/core/text'
import type { ProjectFont } from '@kalka/scene-graph'

/** Where web font stylesheets come from; the only links an import reads. */
const WEB_FONT_STYLESHEET_HOST = 'fonts.googleapis.com'

/**
 * The web font stylesheets a page links, as text for the page an import measures in: the import
 * reads only the page's own styles, and text measured in a fallback font sizes boxes and wraps
 * lines as the design never does. A stylesheet that cannot be read is left out.
 */
export function webFontCSS(
  links: readonly string[],
  cache: Map<string, Promise<string>> = new Map()
): Promise<string> {
  return Promise.all(
    links.map((href) => {
      let url: URL
      try {
        url = new URL(href)
      } catch {
        return ''
      }
      if (url.protocol !== 'https:' || url.hostname !== WEB_FONT_STYLESHEET_HOST) return ''
      let css = cache.get(url.href)
      if (!css) {
        css = fetch(url.href, { credentials: 'omit' })
          .then((response) => (response.ok ? response.text() : ''))
          .catch(() => '')
        cache.set(url.href, css)
      }
      return css
    })
  ).then((sheets) => compact(sheets).join('\n'))
}

/** The first address in an `@font-face` `src`, `url(…)` unquoted. */
function fontFaceURL(src: string): string | null {
  const match = /url\(\s*(['"]?)(.*?)\1\s*\)/.exec(src)
  return match?.[2] || null
}

/**
 * The fonts a page carries in its own `@font-face` rules with the file inlined, as data URLs, kept
 * with the document: the page then draws on the canvas in the very files it was laid out with,
 * not in another version of the family found by name. Faces whose file is elsewhere are left to
 * the usual lookup by name.
 */
export async function pageFontFaces(html: string): Promise<ProjectFont[]> {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const byFamily = new Map<string, ProjectFont>()
  for (const element of parsed.querySelectorAll('style')) {
    const sheet = new CSSStyleSheet()
    try {
      // A style element's markup is its text; typed a string where `textContent` may be null.
      sheet.replaceSync(element.innerHTML)
    } catch {
      continue
    }
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      const family = rule.style
        .getPropertyValue('font-family')
        .trim()
        .replace(/^(['"])(.*)\1$/, '$2')
      const address = fontFaceURL(rule.style.getPropertyValue('src'))
      if (!family || !address?.startsWith('data:')) continue
      const data = await fetch(address)
        .then((response) => response.arrayBuffer())
        .then((buffer) => new Uint8Array(buffer))
        .catch(() => null)
      const format = data && fontFileFormat(data)
      if (!data || !format) continue
      const font = byFamily.get(family) ?? {
        family,
        source: 'file' as const,
        license: null,
        licenseText: null,
        faces: []
      }
      const weight = rule.style.getPropertyValue('font-weight').trim() || '400'
      const style = /italic|oblique/i.test(rule.style.getPropertyValue('font-style'))
        ? 'italic'
        : 'normal'
      const unicodeRange = rule.style.getPropertyValue('unicode-range').trim() || undefined
      font.faces.push({
        file: `${weight.replace(/\s+/g, '-')}-${style}-${font.faces.length + 1}.${format}`,
        weight,
        style,
        ...(unicodeRange ? { unicodeRange } : {}),
        data
      })
      byFamily.set(family, font)
    }
  }
  return [...byFamily.values()]
}

/** The stylesheets an HTML page links, as written in its `<link rel="stylesheet">` tags. */
export function linkedStylesheets(html: string): string[] {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  return compact(
    Array.from(parsed.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i][href]')).map(
      (link) => link.getAttribute('href')
    )
  )
}
