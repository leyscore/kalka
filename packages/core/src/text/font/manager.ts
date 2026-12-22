import type { CanvasKit, TypefaceFontProvider } from 'canvaskit-wasm'
import { uniq } from 'es-toolkit/array'

import type { FontVariation, InterVersion } from '@kalka/scene-graph'

import { DEFAULT_FONT_FAMILY } from '#core/constants'
import type { FontFallbackScript } from '#core/text/fallbacks'
import { INTER_3_FAMILY } from '#core/text/inter'
import { unicodeRangeCovers } from '#core/text/unicode-range'
import {
  normalizedCoverageText,
  WebFontResolver,
  type WebFontFetch,
  type WebFontProviderId,
  type WebFontProviderSettings
} from '#core/text/web-fonts'

import { BrowserFaces, type BrowserFontFace, type ProjectFaceData } from './browser-faces'
import { bundledFontURL, readBundledFont } from './bundled'
import { LoadedFaces } from './faces'
import { InstalledFonts } from './installed'
import { FontProviders } from './providers'
import { ScriptFallbacks } from './script-fallbacks'
import type {
  DownloadedFontCache,
  FontFamilyOption,
  FontInfo,
  FontLoadedSource,
  FontUnavailableReason,
  HostFontLoader,
  LocalFontAccessState
} from './sources'
import { FONT_WEIGHT_NAMES, normalizeFontFamily, styleToWeight, weightToStyle } from './style'
import { isVariableFont } from './variation'

/** Whether a file covers basic Latin letters, as a family's main file does. */
function coversBasicLatin(unicodeRange: string | undefined): boolean {
  return (
    !unicodeRange ||
    unicodeRange
      .split(',')
      .some((part) => unicodeRangeCovers(part, 0x61) && unicodeRangeCovers(part, 0x7a))
  )
}

/** The styles a document's face serves: each named weight a variable font's range covers. */
export function projectFaceStyles(weight: string, style: 'normal' | 'italic'): string[] {
  const [from, to = from] = weight.split(' ').map(Number)
  const named = Object.keys(FONT_WEIGHT_NAMES)
    .map(Number)
    .filter((value) => value >= from && value <= to)
  if (named.length === 0) named.push(from)
  return named.map((value) => weightToStyle(value, style === 'italic'))
}

/** What a font is loaded for, and how to stop loading it. */
export interface FontLoadOptions {
  /** Those it must draw, when it comes in parts. */
  characters?: string
  signal?: AbortSignal
}

/**
 * Loads the fonts text asks for, each from the first place that has it: the document's own files,
 * the computer, Kalka's, a download kept from before, then the web. What loads is given to the
 * CanvasKit renderers and to the browser.
 */
export class FontManager {
  readonly #faces = new LoadedFaces()
  readonly #providers = new FontProviders()
  readonly #browser = new BrowserFaces()
  readonly #installed = new InstalledFonts()
  readonly #web = new WebFontResolver()
  /** Families a document carries: they draw from its files alone, as a page's `@font-face` does. */
  readonly #projectFamilies = new Set<string>()
  /** Layers waiting for their fonts, which are not drawn until then. */
  readonly #blockedNodes = new Set<string>()
  #downloads: DownloadedFontCache | null = null
  readonly #fallbacks = new ScriptFallbacks({
    installed: async (family, allowVariable) => {
      // A face loaded before, installed or downloaded, keeps the source it was loaded from.
      if (this.isStyleLoaded(family, 'Regular')) return true
      const data = await this.#installed.readFallback(family, allowVariable)
      if (data && !this.isStyleLoaded(family, 'Regular'))
        this.markLoaded(family, 'Regular', data, 'fallback')
      return data !== null
    },
    download: async (family, characters, signal) =>
      (await this.loadRemoteFont(family, 'Regular', { characters, signal })) !== null
  })

  // Renderers

  attachProvider(canvasKit: CanvasKit, provider: TypefaceFontProvider): void {
    this.#providers.attach(canvasKit, provider, this.#faces.files())
  }

  detachProvider(provider?: TypefaceFontProvider | null): void {
    this.#providers.detach(provider)
  }

  provider(): TypefaceFontProvider | null {
    return this.#providers.current
  }

  /** The newest provider that `canvasKit` made: one build of it cannot use what another made. */
  providerFor(canvasKit: CanvasKit): TypefaceFontProvider | null {
    return this.#providers.madeBy(canvasKit)
  }

  /** Goes up whenever text laid out before may come out differently now. */
  generation(): number {
    return this.#providers.generation
  }

  blockNodesUntilFontsResolve(nodeIds: readonly string[]): void {
    for (const id of nodeIds) this.#blockedNodes.add(id)
  }

  unblockNodes(nodeIds: readonly string[]): void {
    for (const id of nodeIds) this.#blockedNodes.delete(id)
  }

  isNodeBlocked(nodeId: string): boolean {
    return this.#blockedNodes.has(nodeId)
  }

  // Where fonts come from

  setHostFontLoader(loader: HostFontLoader | null): void {
    this.#installed.setHost(loader)
  }

  setDownloadedFontCache(cache: DownloadedFontCache | null): void {
    this.#downloads = cache
  }

  /** The browser's user agent, which says which system's fonts to fall back to. */
  setFallbackUserAgent(userAgent: string | undefined): void {
    this.#fallbacks.userAgent = userAgent
  }

  setOnlineFontProviders(settings: WebFontProviderSettings): void {
    this.#web.setEnabled(settings)
  }

  enabledOnlineFontProviders(): WebFontProviderId[] {
    return this.#web.enabledProviders()
  }

  setWebFontFetch(fetcher: WebFontFetch | null): void {
    this.#web.setRemoteFetch(fetcher)
  }

  /** The fetch font catalogues are read and downloaded through, as the host configured it. */
  webFontFetch(): WebFontFetch {
    return this.#web.fetcher()
  }

  /** Lets fonts the web did not have be asked for again: one style, one family, or all. */
  resetWebFontFailures(family?: string, style?: string): void {
    this.#web.resetFailures(family, style)
  }

  localAccessState(): LocalFontAccessState {
    return this.#installed.access
  }

  /** Asks the browser for the computer's fonts, which may ask the person. */
  requestLocalFontAccess(): Promise<FontInfo[]> {
    return this.#installed.request()
  }

  preloadWebFontFamilies(): void {
    this.#web.preloadFamilies()
  }

  async listFamilies(): Promise<string[]> {
    return (await this.listFamilyOptions()).map(({ family }) => family)
  }

  /** The families to pick from, each with the nearest place it can come from. */
  async listFamilyOptions(): Promise<FontFamilyOption[]> {
    const installed = await this.#installed.list()
    const online = await Promise.all(
      this.enabledOnlineFontProviders().map(async (source) =>
        (await this.#web.listFamilies(source)).map((family) => ({ family, source }))
      )
    )
    // The last one named wins, so the nearest source comes last.
    const options: FontFamilyOption[] = [
      ...online.toReversed().flat(),
      { family: DEFAULT_FONT_FAMILY, source: 'bundled' },
      ...installed.map(({ family }) => ({ family, source: 'local' as const }))
    ]
    return [...new Map(options.map((option) => [option.family, option])).values()].sort((a, b) =>
      a.family.localeCompare(b.family)
    )
  }

  // Loading

  /** One of Kalka's own files, by its place in the app. */
  fetchBundledFont(url: string): Promise<ArrayBuffer> {
    return readBundledFont(url)
  }

  /** Loads a face from the first place that has it; `characters` are the ones it must draw. */
  async loadFont(
    family: string,
    style = 'Regular',
    wanted: FontLoadOptions = {}
  ): Promise<ArrayBuffer | null> {
    const { characters = '', signal } = wanted
    signal?.throwIfAborted()
    const loaded = this.loadedData(family, style)
    if (loaded) {
      const more = this.#faces.lacks(family, style, characters)
        ? await this.loadRemoteFont(family, style, wanted)
        : null
      return more ?? loaded
    }
    // A style the document's files lack is drawn by the browser from the nearest file it has,
    // bolder or slanted as a page would be, never from another version of the family.
    if (this.#projectFamilies.has(family)) return null
    return (
      (await this.loadLocalFont(family, style)) ??
      (await this.loadCachedFont(family, style, characters)) ??
      (await this.loadRemoteFont(family, style, wanted))
    )
  }

  async ensureNodeFont(family: string, weight: number): Promise<void> {
    await this.loadFont(family, weightToStyle(weight))
  }

  /** Loads a face from the computer, or Kalka's own file of it. */
  async loadLocalFont(family: string, style = 'Regular'): Promise<ArrayBuffer | null> {
    const loaded = this.loadedData(family, style)
    if (loaded) return loaded
    // Figma's Inter comes only from Kalka's own files: an installed Inter is another version.
    const installed = family === INTER_3_FAMILY ? null : await this.#installed.read(family, style)
    if (installed) return this.#add(family, style, installed, 'local')

    const url = bundledFontURL(family, style)
    if (!url) return null
    try {
      const data = await readBundledFont(url)
      return isVariableFont(data) ? null : this.#add(family, style, data, 'bundled')
    } catch (error) {
      console.warn(`Could not read Kalka's file of "${family}" ${style}:`, error)
      return null
    }
  }

  /** Loads a face downloaded before. */
  async loadCachedFont(
    family: string,
    style = 'Regular',
    characters = ''
  ): Promise<ArrayBuffer | null> {
    if (!this.#downloads || family === INTER_3_FAMILY) return null
    try {
      const data = await this.#downloads.read(family, style, characters)
      if (!data) return null
      this.#add(family, style, data, 'cache')
      this.#faces.cover(family, style, characters)
      return data
    } catch (error) {
      console.warn(`Could not read the downloaded font "${family}" ${style}:`, error)
      return null
    }
  }

  /** Downloads a face that draws `characters` and those earlier downloads of it drew. */
  async loadRemoteFont(
    family: string,
    style = 'Regular',
    { characters = '', signal }: FontLoadOptions = {}
  ): Promise<ArrayBuffer | null> {
    signal?.throwIfAborted()
    if (typeof fetch === 'undefined' || family === INTER_3_FAMILY) return null
    const covered = this.#faces.get(family, style)?.covered
    if (characters && covered && !this.#faces.lacks(family, style, characters))
      return this.loadedData(family, style)
    try {
      const wanted = normalizedCoverageText([...(covered ?? []), characters].join(''))
      const names = uniq([family, normalizeFontFamily(family)])
      const found = await this.#web.fetchFont(names, style, { characters: wanted, signal })
      const main = found?.buffers.at(0)
      if (!found || !main) return null
      await this.#keepDownload(family, style, main, wanted)
      this.#add(family, style, main, found.provider)
      this.#faces.cover(family, style, wanted)
      for (const other of found.buffers.slice(1)) this.#addBeside(family, style, other)
      return main
    } catch (error) {
      if (signal?.aborted) throw error
      console.warn(`Could not download "${family}" ${style}:`, error)
      return null
    }
  }

  async #keepDownload(family: string, style: string, data: ArrayBuffer, characters: string) {
    try {
      await this.#downloads?.write(family, style, data, characters)
    } catch (error) {
      console.warn(`Could not keep the downloaded font "${family}" ${style}:`, error)
    }
  }

  /**
   * Draws `family` with a file of a font the document carries: under every style the file
   * serves, before any installed or downloaded face. A family split by script registers each
   * file with its `unicodeRange`, and the file with basic Latin stands for the family's style.
   */
  registerProjectFace(family: string, face: ProjectFaceData): void {
    const { data } = face
    this.#projectFamilies.add(family)
    for (const style of projectFaceStyles(face.weight, face.style)) {
      const loaded = this.#faces.get(family, style)
      if (loaded?.data === data) continue
      if (!loaded || (loaded.source !== 'project' && coversBasicLatin(face.unicodeRange))) {
        this.#faces.set(family, style, data, 'project')
        this.#faces.uncover(family, style)
      } else {
        this.#faces.addOther(family, style, data)
        loaded.source = 'project'
      }
      this.#installed.available(family, style)
    }
    this.#providers.register(family, data)
    this.addBrowserFace({ ...face, family })
  }

  /** Takes a face someone else loaded. */
  markLoaded(
    family: string,
    style: string,
    data: ArrayBuffer,
    source: FontLoadedSource = 'registered'
  ): void {
    this.#add(family, style, data, source)
  }

  /** Draws a style with `data` from now on, the file it had before kept beside it. */
  #add(family: string, style: string, data: ArrayBuffer, source: FontLoadedSource): ArrayBuffer {
    const known = this.loadedData(family, style) === data
    this.#faces.set(family, style, data, source)
    this.#providers.register(family, data)
    if (!known) this.registerFontInBrowser(family, style, data)
    return data
  }

  #addBeside(family: string, style: string, data: ArrayBuffer): void {
    if (!this.#faces.addOther(family, style, data)) return
    this.#providers.register(family, data)
    this.registerFontInBrowser(family, style, data)
  }

  // What is loaded

  loadedData(family: string, style: string): ArrayBuffer | null {
    return this.#faces.get(family, style)?.data ?? null
  }

  loadedFontSource(family: string, style: string): FontLoadedSource | null {
    return this.#faces.get(family, style)?.source ?? null
  }

  /** What the host said kept an installed face from loading, if anything. */
  unavailableReason(family: string, style: string): FontUnavailableReason | null {
    return this.#installed.unavailable(family, style)
  }

  isLoaded(family: string): boolean {
    return this.#faces.hasFamily(family)
  }

  isStyleLoaded(family: string, style: string): boolean {
    return this.loadedData(family, style) !== null
  }

  /** Whether a downloaded face came without some of `characters`. */
  remoteStyleNeedsCoverage(family: string, style: string, characters: readonly string[]): boolean {
    return this.#faces.lacks(family, style, characters)
  }

  /** Where a loaded variable font's axes stand for `style`; null for any other font. */
  namedInstanceVariations(family: string, style: string): FontVariation[] | null {
    return this.#faces.variations(family, style)
  }

  // Fallbacks, for characters a text's own font lacks

  /** Loads the fallbacks of `scripts`, with glyphs for `characters` when they are downloaded. */
  async ensureFallbackPack(
    scripts: FontFallbackScript[] = ['cjk', 'arabic'],
    { characters = '', signal }: FontLoadOptions = {}
  ): Promise<Partial<Record<FontFallbackScript, string[]>>> {
    signal?.throwIfAborted()
    const loaded = await Promise.all(
      scripts.map(async (script) => {
        const families = await this.#fallbacks.load(script, characters, signal)
        return [script, families] as const
      })
    )
    signal?.throwIfAborted()
    return Object.fromEntries(loaded)
  }

  getCJKFallbackFamilies(): string[] {
    return this.#fallbacks.families.cjk
  }

  setCJKFallbackFamily(family: string): void {
    this.#fallbacks.add('cjk', family)
  }

  getArabicFallbackFamilies(): string[] {
    return this.#fallbacks.families.arabic
  }

  setArabicFallbackFamily(family: string): void {
    this.#fallbacks.add('arabic', family)
  }

  /** The faces symbols a text's own font lacks are drawn with, as Figma draws them. */
  getSymbolFallbackFamilies(): string[] {
    return this.#fallbacks.families.symbols
  }

  /**
   * Every fallback family loaded, in the order the renderer tries them after a text's own font:
   * Arabic, then CJK, then symbols.
   */
  fallbackFamilies(): string[] {
    const { arabic, cjk, symbols } = this.#fallbacks.families
    return [...arabic, ...cjk, ...symbols]
  }

  // The browser

  /**
   * The faces handed to the browser that belong on a page of a document using `interVersion`,
   * under the families the page names: its Inter is `Inter`, and the other Inter is left out.
   */
  browserFacesFor(interVersion: InterVersion): BrowserFontFace[] {
    return this.#browser.on(interVersion)
  }

  /** Resolves once the page can draw with every face loaded so far. */
  browserFacesReady(): Promise<void> {
    return this.#browser.ready()
  }

  /** Calls `listener` for each face handed to the browser from now on. */
  onBrowserFace(listener: (face: BrowserFontFace) => void): () => void {
    return this.#browser.listen(listener)
  }

  /** Hands a file to the browser, whose own text needs it too: a rename field, for one. */
  registerFontInBrowser(family: string, style: string, data: ArrayBuffer): void {
    const slant = /italic/i.test(style) ? 'italic' : 'normal'
    this.addBrowserFace({ family, weight: String(styleToWeight(style)), style: slant, data })
  }

  /**
   * Hands a face to the browser as it is: `weight` may be a range, such as a variable font's
   * `200 900`, so text draws at the exact weight it asks for. Artboards receive it too.
   */
  addBrowserFace(face: BrowserFontFace): void {
    this.#browser.add(face)
  }
}

export const fontManager = new FontManager()
