import { relativeURL } from '#dom-css/export/images'
import { claimName } from '#dom-css/names'
import { kebabCase, snakeCase, upperFirst } from 'es-toolkit/string'

import type { SiteProject } from '../types'

/** A name as Shopify takes one for a file: `Été 2026` is `ete-2026`. */
export function fileName(name: string, fallback: string): string {
  const latin = name.normalize('NFKD').replaceAll(/\p{M}/gu, '')
  return kebabCase(latin.replaceAll(/[^\w\s-]/g, ' ')).replaceAll(/[^a-z0-9-]/g, '') || fallback
}

/** Objects that Liquid has everywhere, which a variable of the same name would hide. */
const OBJECTS = new Set(
  'all_products article articles block blog blogs canonical_url cart collection collections content_for_header content_for_layout country currency customer form forloop handle images link linklists localization page pages paginate policy predictive_search product recommendations request routes script search section settings shop store template theme'.split(
    ' '
  )
)
/** Words that are part of the language. */
const WORDS = new Set('and blank contains empty false in nil null or true with for as'.split(' '))

/** Which page a layout is around. The object `page` is Shopify's own. */
export const CURRENT_PAGE = 'current_page'

/** The variable that has the value of a prop. */
export function variableName(prop: string): string {
  if (prop === 'page') return CURRENT_PAGE
  const name = snakeCase(prop)
  return OBJECTS.has(name) || WORDS.has(name) ? `${name}_value` : name
}

/** `card_title_2` for people: `Card title 2`. */
export const labelOf = (id: string) => upperFirst(id.replaceAll(/[_-]+/g, ' ')).trim()

export const claimVariable = (name: string, taken: Set<string>) =>
  claimName(name, taken, { separator: '_' })

export const claimFile = (name: string, taken: Set<string>) =>
  claimName(name, taken, { separator: '-' })

/** A piece of text: words of the design, or the file of the theme that an address was of. */
export type AssetPiece = { words: string } | { file: string }

/** The images and fonts of a site by the name each has in `assets/`, which has no folders. */
export class ThemeAssets {
  readonly #files = new Map<string, string>()
  readonly #fonts = new Map<string, string>()
  readonly #addresses: RegExp | null

  constructor(site: SiteProject) {
    const taken = new Set<string>()
    const flat = (path: string) => {
      const name = path.slice(path.lastIndexOf('/') + 1).replaceAll(/[^\w.-]+/g, '-')
      const dot = name.lastIndexOf('.')
      return claimFile(name.slice(0, dot), taken) + name.slice(dot)
    }
    for (const { path } of site.assets) this.#files.set(`/${path}`, flat(path))
    for (const { path } of site.fonts) this.#fonts.set(path, flat(path))
    // Each is named by a hash of what it holds, so nothing else reads like one.
    const paths = [...this.#files.keys()].map((path) => path.replaceAll('.', '\\.'))
    this.#addresses = paths.length > 0 ? new RegExp(`(${paths.join('|')})`) : null
  }

  image = (path: string): string => this.#files.get(`/${path}`) ?? path

  font = (path: string): string => this.#fonts.get(path) ?? path

  pieces(text: string): AssetPiece[] {
    if (!this.#addresses) return [{ words: text }]
    return text.split(this.#addresses).flatMap((piece): AssetPiece[] => {
      const file = this.#files.get(piece)
      if (file) return [{ file }]
      return piece ? [{ words: piece }] : []
    })
  }

  isUsedIn = (text: string): boolean => this.#addresses?.test(text) ?? false

  /** A stylesheet that is in `assets/` too, so that the files are beside it. */
  stylesheet(css: string): string {
    return this.pieces(css)
      .map((piece) => ('file' in piece ? piece.file : piece.words))
      .join('')
  }

  fontStylesheet(css: string): string {
    let written = css
    for (const [path, file] of this.#fonts)
      written = written.replaceAll(`"${relativeURL(path)}"`, `"${file}"`)
    return written
  }
}
