import { groupBy } from 'es-toolkit'

import type { HTMLEdit, HTMLElementNode, HTMLSource } from '@kalka/engine'
import { editWritten, writtenSource, type SceneGraph, type WrittenHTML } from '@kalka/scene-graph'
import { computeImageHash } from '@kalka/scene-graph/images'

import { fontManager } from '#core/text/fonts'
import { fontFileFormat, mergeProjectFont, registerProjectFonts } from '#core/text/project-fonts'
import { readAgain } from '#core/tools/html/reading'

import {
  fontFaces,
  mapImports,
  mapURLs,
  onlyDeclaresFonts,
  rangeHolds,
  underCondition,
  type FontFaceRule
} from './css'
import { keepMedia, readsRemoteFiles, remoteAddress, RemoteReader, type RemoteKind } from './files'

export { setRemoteFileFetch } from './files'

/**
 * Brings what a page takes from other sites into the document that holds the page: the canvas
 * loads nothing, so opening a design tells no one, and it looks the same offline. A sheet's rules
 * go where its link was, pictures and clips become the document's own, and fonts are kept with it.
 */

/** The address a sheet written into the page came from. */
const SHEET_SOURCE_ATTR = 'data-kalka-source'

/** The page has at least one address with a host. */
const NAMES_A_HOST = /(?:https:)?\/\/[\w[-]/i

/** How deep sheets may bring in other sheets. */
const MAX_IMPORT_DEPTH = 4

/** Sites whose fonts are found by the name of the family, as for any text of a design. */
const FONT_SERVICES = new Set(['fonts.googleapis.com'])

/** The width a picture of a `srcset` should have: a wide column on a sharp screen. */
const PREFERRED_WIDTH = 1600

const MEDIA_ATTRIBUTES: Readonly<Partial<Record<string, Readonly<Record<string, RemoteKind>>>>> = {
  img: { src: 'image' },
  input: { src: 'image' },
  image: { href: 'image', 'xlink:href': 'image' },
  feImage: { href: 'image', 'xlink:href': 'image' },
  video: { poster: 'image', src: 'video' }
}

interface PageElement extends Omit<HTMLElementNode, 'attributes'> {
  attributes: Readonly<Partial<Record<string, string>>>
  /** The words of a `<style>`. */
  css: string
  parentName: string | undefined
}

function pageElements(source: HTMLSource): PageElement[] {
  const nodes = source.elements(source.outline()[0].id)
  const names = new Map(nodes.map((node) => [node.id, node.name]))
  const texts: Partial<Record<string, HTMLElementNode[]>> = groupBy(nodes, ({ parent, text }) =>
    text === undefined ? 'none' : String(parent)
  )
  return nodes.flatMap((node) => {
    const { attributes, parent } = node
    if (!attributes || !node.written) return []
    const css = node.name === 'style' ? (texts[node.id] ?? []).map(({ text }) => text).join('') : ''
    return { ...node, attributes, css, parentName: names.get(parent ?? -1) }
  })
}

/** The style sheet a `<link>` brings in; none for one that is off until someone picks it. */
function linkedSheet({ name, attributes }: PageElement): URL | null {
  if (name !== 'link' || 'disabled' in attributes) return null
  const relations = (attributes.rel ?? '').toLowerCase().split(/\s+/)
  if (!relations.includes('stylesheet') || relations.includes('alternate')) return null
  return remoteAddress(attributes.href ?? '')
}

/** The attributes of an element that name one file each. */
function mediaAttributes({ name, attributes, parentName }: PageElement) {
  const kinds =
    name === 'source' && parentName === 'video'
      ? { src: 'video' as const }
      : MEDIA_ATTRIBUTES[name ?? '']
  return Object.entries(kinds ?? {}).flatMap(([attribute, kind]) => {
    const url = remoteAddress(attributes[attribute] ?? '')
    return url ? [{ attribute, kind, url }] : []
  })
}

/** The picture of a `srcset` to keep, with the size it says: the sharpest anyone needs. */
function bestCandidate(srcset: string): { url: URL; descriptor: string } | null {
  const candidates = srcset
    .split(/,\s+|,(?=https?:|\/\/)/i)
    .flatMap((entry) => {
      const [address = '', descriptor = '1x'] = entry.trim().split(/\s+/)
      const url = remoteAddress(address)
      const size = Number.parseFloat(descriptor)
      const width = descriptor.endsWith('w') ? size : (size * PREFERRED_WIDTH) / 2
      return url ? [{ url, descriptor, width }] : []
    })
    .toSorted((a, b) => a.width - b.width)
  return candidates.find(({ width }) => width >= PREFERRED_WIDTH) ?? candidates.at(-1) ?? null
}

/** A sheet read from `base` with every address in it made whole. */
function absoluteSheet(css: string, base: URL): string {
  const whole = (address: string) =>
    /^(?:#|data:|blob:)/i.test(address) || !URL.canParse(address, base)
      ? undefined
      : new URL(address, base).href
  return mapURLs(
    mapImports(css, ({ address, condition }) => {
      const url = whole(address)
      return url && `@import url("${url}")${condition && ` ${condition}`};`
    }),
    whole,
    { inFonts: true }
  )
}

class PageFiles {
  hasNewFonts = false
  private readonly characters: ReadonlySet<number>

  constructor(
    private readonly graph: SceneGraph,
    private readonly reader: RemoteReader,
    html: string
  ) {
    // The letters that `text-transform` gives count too; markup among them does no harm.
    this.characters = new Set(
      Array.from(html + html.toUpperCase(), (character) => character.codePointAt(0) ?? 0)
    )
  }

  /** What to change in the page for one of its elements. */
  async edits(element: PageElement): Promise<HTMLEdit[]> {
    const { id, attributes, name, css } = element
    const sheet = linkedSheet(element)
    if (sheet) return this.linked(id, sheet, attributes.media)
    if (name === 'style') {
      const brought = await this.sheet(css)
      return brought === css ? [] : [{ op: 'content', id, html: inStyle(brought) }]
    }
    const set = (attribute: string, value: string): HTMLEdit => ({
      op: 'attribute',
      id,
      name: attribute,
      value
    })
    const edits = await Promise.all([
      ...mediaAttributes(element).map(async ({ attribute, kind, url }) => {
        const kept = await this.media(url, kind)
        return kept ? [set(attribute, kept)] : []
      }),
      this.candidates(element, set),
      this.inlineStyle(attributes.style, set)
    ])
    return edits.flat()
  }

  private async linked(id: number, url: URL, media: string | undefined): Promise<HTMLEdit[]> {
    const css = await this.sheetFrom(url, 0)
    if (css === null) return []
    const condition = media ? ` media="${escapeAttribute(media)}"` : ''
    const from = `${SHEET_SOURCE_ATTR}="${escapeAttribute(url.href)}"`
    return [{ op: 'replace', id, html: `<style ${from}${condition}>${inStyle(css)}</style>` }]
  }

  private async candidates(
    { name, attributes: { src, srcset } }: PageElement,
    set: (name: string, value: string) => HTMLEdit
  ): Promise<HTMLEdit[]> {
    if (!srcset || (name !== 'img' && name !== 'source')) return []
    const best = bestCandidate(srcset)
    const kept = best && (await this.media(best.url, 'image'))
    if (!kept) return []
    const edits = [set('srcset', `${kept} ${best.descriptor}`)]
    // A layer takes its picture from `src`.
    if (name === 'img' && !src) edits.push(set('src', kept))
    return edits
  }

  private async inlineStyle(
    style: string | undefined,
    set: (name: string, value: string) => HTMLEdit
  ): Promise<HTMLEdit[]> {
    if (!style) return []
    const brought = await this.pictures(style)
    return brought === style ? [] : [set('style', brought)]
  }

  private async media(url: URL, kind: RemoteKind): Promise<string | null> {
    const file = await this.reader.read(url, kind)
    return file && keepMedia(this.graph.images, file.bytes) + url.hash
  }

  /**
   * The rules of a sheet on another site; null to leave its link where it is, when it cannot be
   * read or only declares fonts, which the document then has.
   */
  private async sheetFrom(url: URL, depth: number): Promise<string | null> {
    const file = await this.reader.read(url, 'sheet')
    if (!file) return null
    const css = absoluteSheet(new TextDecoder().decode(file.bytes), file.address)
    if (!onlyDeclaresFonts(css)) return this.sheet(css, depth)
    if (!FONT_SERVICES.has(url.hostname)) await this.sheet(css, depth)
    return null
  }

  /** A sheet with what it takes from other sites brought in. */
  private async sheet(css: string, depth = 0): Promise<string> {
    if (!NAMES_A_HOST.test(css)) return css
    const imports: { url: URL; condition: string }[] = []
    mapImports(css, ({ address, condition }) => {
      const url = remoteAddress(address)
      if (url && depth < MAX_IMPORT_DEPTH) imports.push({ url, condition })
      return undefined
    })
    const [sheets, pictured] = await Promise.all([
      Promise.all(
        imports.map(async ({ url, condition }) => {
          const rules = await this.sheetFrom(url, depth + 1)
          return [url.href, rules === null ? null : underCondition(rules, condition)] as const
        })
      ),
      this.pictures(css),
      Promise.all(fontFaces(css).map((face) => this.font(face)))
    ])
    const brought = new Map(sheets)
    // An `@import` counts only before every rule, so those left go first.
    const left: string[] = []
    const rules = mapImports(pictured, ({ address, condition }) => {
      const url = remoteAddress(address)
      const own = url && brought.get(url.href)
      if (typeof own === 'string') return own
      left.push(`@import url("${address}")${condition && ` ${condition}`};`)
      return ''
    })
    return sheets.every(([, own]) => own === null) ? pictured : [...left, rules].join('\n')
  }

  private async pictures(css: string): Promise<string> {
    const urls = new Map<string, URL>()
    mapURLs(css, (address) => {
      const url = remoteAddress(address)
      if (url) urls.set(address, url)
      return undefined
    })
    if (urls.size === 0) return css
    const kept = new Map(
      await Promise.all(
        [...urls].map(async ([address, url]) => [address, await this.media(url, 'image')] as const)
      )
    )
    return mapURLs(css, (address) => kept.get(address) ?? undefined)
  }

  /** Keeps the font file of a face with the document, when the page has letters it draws. */
  private async font(face: FontFaceRule): Promise<void> {
    if (!rangeHolds(face.unicodeRange, this.characters)) return
    for (const address of face.addresses) {
      const url = remoteAddress(address)
      if (!url) continue
      const file = await this.reader.read(url, 'font')
      const format = file && fontFileFormat(file.bytes)
      if (!format) continue
      const { family, weight, style, unicodeRange } = face
      const existing = this.graph.fonts.get(family)
      if (existing && existing.source !== 'file') return
      const name = [
        weight.replaceAll(/[^\w]+/g, '-'),
        style,
        computeImageHash(file.bytes).slice(0, 8)
      ]
      this.hasNewFonts = true
      this.graph.setProjectFont(
        mergeProjectFont(existing, {
          family,
          source: 'file',
          license: null,
          licenseText: null,
          faces: [
            {
              file: `${name.join('-')}.${format}`,
              weight,
              style,
              ...(unicodeRange && { unicodeRange }),
              data: file.bytes
            }
          ]
        })
      )
      return
    }
  }
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
}

/** CSS as the content of a `<style>`, which nothing in it may end. */
function inStyle(css: string): string {
  return css.replaceAll(/<\/(?=style)/gi, String.raw`<\/`)
}

const readers = new WeakMap<SceneGraph, RemoteReader>()

/**
 * A page's code with the files it takes from other sites brought into the document; the same
 * object when there are none. Files that did not come before are asked for again with `again`.
 */
export async function withRemoteFiles(
  graph: SceneGraph,
  code: WrittenHTML,
  { again = false } = {}
): Promise<WrittenHTML> {
  if (!readsRemoteFiles() || !NAMES_A_HOST.test(code.html)) return code
  const source = writtenSource(code)
  if (!source) return code
  let reader = again ? undefined : readers.get(graph)
  if (!reader) readers.set(graph, (reader = new RemoteReader()))
  const files = new PageFiles(graph, reader, code.html)
  const edits = await Promise.all(pageElements(source).map((element) => files.edits(element)))
  if (files.hasNewFonts) {
    // The page is measured next, in its own fonts.
    registerProjectFonts(graph)
    await fontManager.browserFacesReady()
  }
  return editWritten(code, (page) => {
    for (const edit of edits.flat()) page.edit(edit)
  })
}

/** Brings in what an artboard's page still takes from other sites, and reads its layers again. */
export async function loadRemoteFiles(graph: SceneGraph, artboardId: string): Promise<void> {
  const artboard = graph.getNode(artboardId)
  if (!artboard?.written) return
  const code = await withRemoteFiles(graph, artboard.written, { again: true })
  if ((await readAgain(graph, artboard, code)) === 'outdated')
    await loadRemoteFiles(graph, artboardId)
}

/** The other sites a page takes files from that the document does not have, by host. */
export function missingRemoteFiles(graph: SceneGraph, code: WrittenHTML): string[] {
  if (!NAMES_A_HOST.test(code.html)) return []
  const source = writtenSource(code)
  if (!source) return []
  const hosts = new Set<string>()
  const add = (url: URL | null | undefined) => {
    if (url && !FONT_SERVICES.has(url.hostname)) hosts.add(url.hostname)
  }
  const address = (written: string) => {
    add(remoteAddress(written))
    return undefined
  }
  for (const element of pageElements(source)) {
    const { css, attributes } = element
    add(linkedSheet(element))
    for (const { url } of mediaAttributes(element)) add(url)
    if (element.name === 'img' || element.name === 'source')
      add(bestCandidate(attributes.srcset ?? '')?.url)
    mapURLs(attributes.style ?? '', address)
    mapURLs(css, address)
    mapImports(css, (sheet) => address(sheet.address))
    for (const { family, addresses } of fontFaces(css))
      if (!graph.fonts.has(family)) addresses.forEach(address)
  }
  return [...hosts]
}
