import type { DesignDocument, DesignNode } from '#dom-css/types'
import { fromUint8Array } from 'js-base64'

import { normalizeFontFamily } from '@kalka/scene-graph'

/** A font face the exported text uses. */
export interface WebFontFaceRequest {
  family: string
  weight: number
  style?: 'normal' | 'italic'
}

/** What each font format is called as a file served to a browser. */
const MEDIA_TYPES = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  opentype: 'font/otf',
  truetype: 'font/ttf'
}

/** A font file found for a page, with what its `@font-face` rule says about it. */
export interface WebFontFaceAsset {
  path: string
  content: Uint8Array
  format: keyof typeof MEDIA_TYPES
  family: string
  /** One weight, or the lightest and the heaviest of a variable font. */
  weight: string | number | [number, number]
  style: string
  stretch?: string
  display?: string
  unicodeRange?: string[]
}

/** Finds font files for the requested faces; paths start with `assetBasePath`. */
export type WebFontFaceResolver = (
  fonts: WebFontFaceRequest[],
  assetBasePath: string
) => Promise<WebFontFaceAsset[]>

/** The font faces that the text of some documents uses, once each. */
export class FontFaceRequests {
  readonly #faces = new Map<string, WebFontFaceRequest>()

  addDocument(document: DesignDocument): this {
    for (const node of document.children) this.#addNode(node)
    return this
  }

  #addNode(node: DesignNode): void {
    if (node.type === 'text') return
    const layer = node.sourceSceneNode
    if (layer?.type === 'TEXT') {
      const face: WebFontFaceRequest = {
        family: normalizeFontFamily(leadingFamily(layer.fontFamily)),
        weight: layer.fontWeight,
        style: layer.italic ? 'italic' : 'normal'
      }
      this.#faces.set(Object.values(face).join('|'), face)
    }
    for (const child of node.children) this.#addNode(child)
  }

  all(): WebFontFaceRequest[] {
    return [...this.#faces.values()]
  }
}

/** The first family of a CSS list, out of its quotes. */
function leadingFamily(list: string): string {
  const family = (list.split(',', 1).at(0) ?? '').trim()
  return /^(["'])(.*)\1$/s.exec(family)?.[2] ?? family
}

interface StylesheetPlace {
  /** The folder the stylesheet is in, which font paths are written relative to. */
  from: string
  /** `font-display` for every face, rather than each face's own. */
  display?: string
  /** Each font's file in its rule, for a page that ships as one file. */
  inline?: boolean
}

/** Where a font's rule loads it from: its file, seen from the stylesheet, or its own bytes. */
function fontURL({ path, content, format }: WebFontFaceAsset, place: StylesheetPlace): string {
  if (place.inline) return `data:${MEDIA_TYPES[format]};base64,${fromUint8Array(content)}`
  const folder = place.from && `${place.from}/`
  const relative = path.startsWith(folder) ? path.slice(folder.length) : path
  return new URL(relative, 'file:///').pathname.slice(1)
}

/** The descriptors of a font's `@font-face` rule in writing order; those without a value stay out. */
function descriptors(
  asset: WebFontFaceAsset,
  place: StylesheetPlace
): Record<string, string | undefined> {
  const { family, weight, style, unicodeRange } = asset
  const source = JSON.stringify(fontURL(asset, place))
  return {
    'font-family': JSON.stringify(family),
    src: `url(${source}) format(${JSON.stringify(asset.format)})`,
    'font-weight': [weight].flat().join(' '),
    'font-style': style,
    'font-display': place.display ?? asset.display ?? 'swap',
    'font-stretch': asset.stretch,
    'unicode-range': unicodeRange?.join(',')
  }
}

/** `@font-face` rules for font files, as a stylesheet in the folder `place.from`. */
export async function fontFaceStylesheet(
  assets: readonly WebFontFaceAsset[],
  place: StylesheetPlace
): Promise<string> {
  if (assets.length === 0) return ''
  // Loaded only when fonts ship as files; the CSS object model is not bundled for browsers.
  const { CSSFontFaceRule } = await import('@acemir/cssom')
  const rules = assets.map((asset) => {
    const rule = new CSSFontFaceRule()
    for (const [name, value] of Object.entries(descriptors(asset, place)))
      if (value) rule.style.setProperty(name, value)
    return rule.cssText
  })
  return rules.join('')
}
