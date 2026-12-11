/* eslint-disable max-lines -- font loading and registration share FontManager lifecycle state */

import type { CanvasKit, TypefaceFontProvider } from 'canvaskit-wasm'

import type { FontVariation, InterVersion, SceneGraph } from '@kalka/scene-graph'

import { DEFAULT_FONT_FAMILY, IS_BROWSER } from '#core/constants'
import {
  chooseLocalFontMatch,
  FONT_WEIGHT_NAMES,
  normalizeFontFamily,
  styleToWeight,
  weightToStyle
} from '#core/text/font/style'
import { isVariableFont, namedInstanceVariations } from '#core/text/font/variation'

export * from '#core/text/font/sources'
export * from '#core/text/font/style'
export * from '#core/text/font/variation'
import { fontFallbackEntry } from '#core/text/fallbacks'
import type { FontFallbackScript } from '#core/text/fallbacks'
import { UnsupportedFontFormatError } from '#core/text/font/sources'
import type {
  DownloadedFontCache,
  FontFamilyOption,
  FontInfo,
  FontLoadedSource,
  FontUnavailableReason,
  HostFontLoader,
  LocalFontAccessState
} from '#core/text/font/sources'
import {
  cssFontFamily,
  fontFamilyServesInter,
  INTER_3_FAMILY,
  inter3FontURL
} from '#core/text/inter'
import { collectGraphFontKeys } from '#core/text/requirements'
import { normalizedCoverageText, WebFontResolver } from '#core/text/web-fonts'
import type { WebFontFetch, WebFontProviderId } from '#core/text/web-fonts'

type FindLocalFontOptions = { allowVariable?: boolean }

const BUNDLED_FONTS: Record<string, string> = {
  'Inter|Regular': '/Inter-Regular.ttf',
  'Inter|Medium': '/Inter-Medium.ttf',
  'Inter|SemiBold': '/Inter-SemiBold.ttf',
  'Inter|Bold': '/Inter-Bold.ttf',
  'Inter|ExtraBold': '/Inter-ExtraBold.ttf',
  'Noto Naskh Arabic|Regular': '/NotoNaskhArabic-Regular.ttf'
}

/** A face the page can draw with, as handed to the browser. */
export interface BrowserFontFace {
  family: string
  weight: string
  style: 'normal' | 'italic'
  data: ArrayBuffer
  /** The characters the file covers, for a family split into one file per script. */
  unicodeRange?: string
}

/** A file of a font a document carries, as {@link FontManager.registerProjectFace} takes it. */
export interface ProjectFaceData {
  /** A weight such as `400`, or a variable font's range, such as `100 900`. */
  weight: string
  style: 'normal' | 'italic'
  data: ArrayBuffer
  unicodeRange?: string
}

/** Whether a `unicode-range` covers basic Latin letters, which a family's main file holds. */
function coversBasicLatin(unicodeRange: string | undefined): boolean {
  if (!unicodeRange) return true
  return unicodeRange.split(',').some((part) => {
    const [start, end = start] = part.trim().replace(/^U\+/i, '').split('-')
    const from = Number.parseInt(start.replaceAll('?', '0'), 16)
    const to = Number.parseInt(end.replaceAll('?', 'F'), 16)
    return from <= 0x61 && to >= 0x7a
  })
}

/** The styles a document's face serves: each named weight a variable font's range covers. */
export function projectFaceStyles(weight: string, style: 'normal' | 'italic'): string[] {
  const [from, to = from] = weight.split(' ').map(Number)
  const italic = style === 'italic'
  const weights = Object.keys(FONT_WEIGHT_NAMES)
    .map(Number)
    .filter((named) => named >= from && named <= to)
  return (weights.length > 0 ? weights : [from]).map((named) => weightToStyle(named, italic))
}

export class FontManager {
  private loadedFamilies = new Map<string, ArrayBuffer>()
  /** Installed fallback faces read or being read, so concurrent requests share one read. */
  private localFallbackReads = new Map<string, Promise<ArrayBuffer | null>>()
  private browserFaces: BrowserFontFace[] = []
  private browserFaceListeners = new Set<(face: BrowserFontFace) => void>()
  private loadedFamilySources = new Map<string, FontLoadedSource>()
  /** Families a document carries: they draw from its files alone, as a page's `@font-face` does. */
  private projectFamilies = new Set<string>()
  private unavailableFaces = new Map<string, FontUnavailableReason>()
  /** Faces on their way, by `family|style`, with how many loads are fetching each. */
  private loadingFaces = new Map<string, number>()
  private loadingListeners = new Set<() => void>()
  private supplementalFamilyData = new Map<string, ArrayBuffer[]>()
  private remoteCoverage = new Map<string, Set<string>>()
  private instanceVariations = new WeakMap<ArrayBuffer, Map<string, FontVariation[] | null>>()
  private blockedNodeIds = new Set<string>()
  private fontProvider: TypefaceFontProvider | null = null
  private fontProviders = new Set<TypefaceFontProvider>()
  private providerCanvasKits = new WeakMap<TypefaceFontProvider, CanvasKit>()
  private registrationGeneration = 0
  private providerRegistrations = new WeakMap<TypefaceFontProvider, Map<string, Set<ArrayBuffer>>>()
  private localFonts: FontInfo[] | null = null
  private localFontAccessState: LocalFontAccessState = IS_BROWSER ? 'prompt' : 'unsupported'
  private downloadedFontCache: DownloadedFontCache | null = null
  private fallbackUserAgent: string | undefined
  private hostFontLoader: HostFontLoader | null = null
  private webFonts = new WebFontResolver()
  private cjkFallbackFamilies: string[] = []
  private cjkFallbackPromise: Promise<string[]> | null = null
  private arabicFallbackFamilies: string[] = []
  private arabicFallbackPromise: Promise<string[]> | null = null
  private symbolFallbackFamilies: string[] = []

  attachProvider(canvasKit: CanvasKit, provider: TypefaceFontProvider): void {
    this.fontProviders.add(provider)
    this.providerCanvasKits.set(provider, canvasKit)
    this.fontProvider = provider
    this.providerRegistrations.set(provider, new Map())
    this.registrationGeneration++
    for (const [cacheKey, data] of this.loadedFamilies) {
      const separator = cacheKey.indexOf('|')
      const family = cacheKey.slice(0, separator)
      this.registerFontInProvider(provider, family, data)
      for (const supplemental of this.supplementalFamilyData.get(cacheKey) ?? []) {
        this.registerFontInProvider(provider, family, supplemental)
      }
    }
  }

  detachProvider(provider?: TypefaceFontProvider | null): void {
    if (!provider) {
      this.fontProviders.clear()
      this.fontProvider = null
      this.providerRegistrations = new WeakMap()
      return
    }
    this.fontProviders.delete(provider)
    this.providerRegistrations.delete(provider)
    if (this.fontProvider === provider) {
      this.fontProvider = Array.from(this.fontProviders).at(-1) ?? null
    }
  }

  provider(): TypefaceFontProvider | null {
    return this.fontProvider
  }

  /** The latest attached provider made by `canvasKit`; another build's provider cannot shape with it. */
  providerFor(canvasKit: CanvasKit): TypefaceFontProvider | null {
    return (
      Array.from(this.fontProviders)
        .reverse()
        .find((provider) => this.providerCanvasKits.get(provider) === canvasKit) ?? null
    )
  }

  generation(): number {
    return this.registrationGeneration
  }

  blockNodesUntilFontsResolve(nodeIds: readonly string[]): void {
    for (const nodeId of nodeIds) this.blockedNodeIds.add(nodeId)
  }

  unblockNodes(nodeIds: readonly string[]): void {
    for (const nodeId of nodeIds) this.blockedNodeIds.delete(nodeId)
  }

  isNodeBlocked(nodeId: string): boolean {
    return this.blockedNodeIds.has(nodeId)
  }

  localAccessState(): LocalFontAccessState {
    return this.localFontAccessState
  }

  setDownloadedFontCache(cache: DownloadedFontCache | null): void {
    this.downloadedFontCache = cache
  }

  setFallbackUserAgent(userAgent: string | undefined): void {
    this.fallbackUserAgent = userAgent
  }

  setHostFontLoader(loader: HostFontLoader | null): void {
    this.hostFontLoader = loader
    this.localFallbackReads.clear()
  }

  setOnlineFontProviders(settings: Partial<Record<WebFontProviderId, boolean>>): void {
    this.webFonts.setEnabled(settings)
  }

  setWebFontFetch(fetcher: WebFontFetch | null): void {
    this.webFonts.setRemoteFetch(fetcher)
  }

  /** The fetch font catalogues are read and downloaded through, as the host configured it. */
  webFontFetch(): WebFontFetch {
    return this.webFonts.fetcher()
  }

  resetWebFontFailures(family?: string, style?: string): void {
    this.webFonts.resetFailures(family, style)
  }

  enabledOnlineFontProviders(): WebFontProviderId[] {
    return this.webFonts.enabledProviders()
  }

  async loadCachedFont(
    family: string,
    style = 'Regular',
    characters = ''
  ): Promise<ArrayBuffer | null> {
    if (family === INTER_3_FAMILY) return null
    const cached = await this.readDownloadedFont(family, style, characters)
    if (!cached) return null
    const key = `${family}|${style}`
    const loadedCoverage = this.remoteCoverage.get(key) ?? new Set<string>()
    for (const character of normalizedCoverageText(characters)) loadedCoverage.add(character)
    this.remoteCoverage.set(key, loadedCoverage)
    return this.registerAndCache(family, style, cached, 'cache')
  }

  async requestLocalFontAccess(): Promise<FontInfo[]> {
    if (!IS_BROWSER || !window.queryLocalFonts) {
      this.localFontAccessState = 'unsupported'
      this.localFonts = []
      return []
    }
    try {
      const fonts = await window.queryLocalFonts()
      const seen = new Set<string>()
      const result: FontInfo[] = []
      for (const f of fonts) {
        const key = `${f.family}|${f.style}`
        if (seen.has(key)) continue
        seen.add(key)
        result.push({
          family: f.family,
          fullName: f.fullName,
          style: f.style,
          postscriptName: f.postscriptName
        })
      }
      this.localFonts = result
      this.localFontAccessState = 'granted'
      this.localFallbackReads.clear()
      return result
    } catch {
      this.localFonts = []
      this.localFontAccessState = 'denied'
      return []
    }
  }

  async listFamilies(): Promise<string[]> {
    const options = await this.listFamilyOptions()
    return options.map((option) => option.family)
  }

  async listFamilyOptions(): Promise<FontFamilyOption[]> {
    const fonts = this.localFonts ?? (await this.requestLocalFontAccess())
    const webFontFamilies = await Promise.all(
      this.enabledOnlineFontProviders().map(async (provider) => ({
        provider,
        families: await this.webFonts.listFamilies(provider)
      }))
    )
    const byFamily = new Map<string, FontFamilyOption>()
    byFamily.set(DEFAULT_FONT_FAMILY, { family: DEFAULT_FONT_FAMILY, source: 'bundled' })
    for (const { provider, families } of webFontFamilies) {
      for (const family of families) {
        if (!byFamily.has(family)) byFamily.set(family, { family, source: provider })
      }
    }
    for (const font of fonts) byFamily.set(font.family, { family: font.family, source: 'local' })
    return [...byFamily.values()].sort((a, b) => a.family.localeCompare(b.family))
  }

  preloadWebFontFamilies(): void {
    this.webFonts.preloadFamilies()
  }

  async fetchBundledFont(url: string): Promise<ArrayBuffer | null> {
    if (IS_BROWSER) {
      const response = await fetch(url)
      return response.arrayBuffer()
    }
    const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises')
    const { resolve, dirname } = await import(/* @vite-ignore */ 'node:path')
    const { fileURLToPath } = await import(/* @vite-ignore */ 'node:url')
    const packageJSONURL = import.meta.resolve('@kalka/core/package.json')
    const packageRoot = dirname(fileURLToPath(packageJSONURL))
    const assetPath = resolve(packageRoot, `assets${url}`)
    const buf = await readFile(assetPath)
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  }

  async loadLocalFont(family: string, style = 'Regular'): Promise<ArrayBuffer | null> {
    const cacheKey = `${family}|${style}`
    const loaded = this.loadedFamilies.get(cacheKey)
    if (loaded) {
      this.registerFontInCanvasKit(family, loaded)
      return loaded
    }

    // Figma's Inter comes only from Kalka's own files: an installed Inter is another version.
    if (family !== INTER_3_FAMILY) {
      const hostBuffer = await this.loadHostFont(family, style)
      if (hostBuffer) return this.registerAndCache(family, style, hostBuffer, 'local')
      const localBuffer = await this.findLocalFont(family, style)
      if (localBuffer) return this.registerAndCache(family, style, localBuffer, 'local')
    }

    const bundledURL = family === INTER_3_FAMILY ? inter3FontURL(style) : BUNDLED_FONTS[cacheKey]
    if (!bundledURL) return null
    try {
      const buffer = await this.fetchBundledFont(bundledURL)
      return buffer && !isVariableFont(buffer)
        ? this.registerAndCache(family, style, buffer, 'bundled')
        : null
    } catch (e) {
      console.warn(`Bundled font load failed for "${family}" ${style}:`, e)
      return null
    }
  }

  async loadRemoteFont(
    family: string,
    style = 'Regular',
    characters = '',
    signal?: AbortSignal
  ): Promise<ArrayBuffer | null> {
    signal?.throwIfAborted()
    if (typeof fetch === 'undefined' || family === INTER_3_FAMILY) return null
    const coverage = this.remoteCoverage.get(`${family}|${style}`)
    if (
      characters &&
      coverage &&
      Array.from(characters).every((character) => coverage.has(character))
    ) {
      return this.loadedData(family, style)
    }
    try {
      const requestedCharacters = normalizedCoverageText(
        `${coverage ? Array.from(coverage).join('') : ''}${characters}`
      )
      const normalized = normalizeFontFamily(family)
      const families = normalized === family ? [family] : [family, normalized]
      const resolved = await this.webFonts.fetchFont(families, style, requestedCharacters, signal)
      if (!resolved || resolved.buffers.length === 0) return null
      const primary = resolved.buffers[0]
      await this.writeDownloadedFont(family, style, primary, requestedCharacters)
      const registered = this.registerAndCache(family, style, primary, resolved.provider)
      const loadedCoverage = this.remoteCoverage.get(`${family}|${style}`) ?? new Set<string>()
      for (const character of requestedCharacters) loadedCoverage.add(character)
      this.remoteCoverage.set(`${family}|${style}`, loadedCoverage)
      for (const supplemental of resolved.buffers.slice(1)) {
        this.registerSupplemental(family, style, supplemental)
      }
      return registered
    } catch (e) {
      if (signal?.aborted) throw e
      console.warn(`Web font fetch failed for "${family}" ${style}:`, e)
      return null
    }
  }

  async loadFont(
    family: string,
    style = 'Regular',
    characters = '',
    signal?: AbortSignal
  ): Promise<ArrayBuffer | null> {
    signal?.throwIfAborted()
    const loaded = this.loadedData(family, style)
    if (loaded) {
      this.registerFontInCanvasKit(family, loaded)
      const remoteCoverage = this.remoteCoverage.get(`${family}|${style}`)
      const missingRemoteCoverage = Boolean(
        characters &&
        remoteCoverage &&
        Array.from(characters).some((character) => !remoteCoverage.has(character))
      )
      return missingRemoteCoverage
        ? ((await this.loadRemoteFont(family, style, characters, signal)) ?? loaded)
        : loaded
    }

    // A style the document's files lack is drawn by the browser from the nearest file it has,
    // bolder or slanted as a page would be, never from another version of the family.
    if (this.projectFamilies.has(family)) return null

    const key = `${family}|${style}`
    this.setLoading(key, 1)
    try {
      return (
        (await this.loadLocalFont(family, style)) ??
        (await this.loadCachedFont(family, style, characters)) ??
        (await this.loadRemoteFont(family, style, characters, signal))
      )
    } finally {
      this.setLoading(key, -1)
    }
  }

  private setLoading(key: string, change: 1 | -1): void {
    const count = (this.loadingFaces.get(key) ?? 0) + change
    if (count > 0) this.loadingFaces.set(key, count)
    else this.loadingFaces.delete(key)
    for (const listener of this.loadingListeners) listener()
  }

  /** Whether a face is still being fetched, so text drawn in a stand-in meanwhile is no issue yet. */
  isFaceLoading(family: string, style: string): boolean {
    return this.loadingFaces.has(`${family}|${style}`)
  }

  /** Calls `listener` each time a face starts or stops loading. */
  onFaceLoading(listener: () => void): () => void {
    this.loadingListeners.add(listener)
    return () => this.loadingListeners.delete(listener)
  }

  async ensureNodeFont(family: string, weight: number): Promise<void> {
    await this.loadFont(family, weightToStyle(weight))
  }

  /**
   * Draws `family` with a file of a font the document carries: under every style the file
   * serves, before any installed or downloaded face. A family split by script registers each
   * file with its `unicodeRange`, and the file with basic Latin stands for the family's style.
   */
  registerProjectFace(family: string, face: ProjectFaceData): void {
    const primary = coversBasicLatin(face.unicodeRange)
    this.projectFamilies.add(family)
    for (const style of projectFaceStyles(face.weight, face.style)) {
      const key = `${family}|${style}`
      const existing = this.loadedFamilies.get(key)
      if (existing === face.data) continue
      if (!existing || (primary && this.loadedFamilySources.get(key) !== 'project')) {
        if (existing) this.addSupplementalData(key, existing)
        this.loadedFamilies.set(key, face.data)
        this.remoteCoverage.delete(key)
      } else this.addSupplementalData(key, face.data)
      this.loadedFamilySources.set(key, 'project')
      this.unavailableFaces.delete(key)
    }
    this.registerFontInCanvasKit(family, face.data)
    this.addBrowserFace({
      family,
      weight: face.weight,
      style: face.style,
      data: face.data,
      ...(face.unicodeRange ? { unicodeRange: face.unicodeRange } : {})
    })
  }

  private addSupplementalData(key: string, data: ArrayBuffer): void {
    const supplemental = this.supplementalFamilyData.get(key) ?? []
    if (!supplemental.includes(data)) supplemental.push(data)
    this.supplementalFamilyData.set(key, supplemental)
  }

  markLoaded(
    family: string,
    style: string,
    data: ArrayBuffer,
    source: FontLoadedSource = 'registered'
  ): void {
    this.registerAndCache(family, style, data, source)
  }

  loadedFontSource(family: string, style: string): FontLoadedSource | null {
    return this.loadedFamilySources.get(`${family}|${style}`) ?? null
  }

  /** Why the host could not load an installed face, when it reported a reason. */
  unavailableReason(family: string, style: string): FontUnavailableReason | null {
    return this.unavailableFaces.get(`${family}|${style}`) ?? null
  }

  isLoaded(family: string): boolean {
    return [...this.loadedFamilies.keys()].some((k) => k.startsWith(`${family}|`))
  }

  isStyleLoaded(family: string, style: string): boolean {
    return this.loadedFamilies.has(`${family}|${style}`)
  }

  remoteStyleNeedsCoverage(family: string, style: string, characters: readonly string[]): boolean {
    const coverage = this.remoteCoverage.get(`${family}|${style}`)
    return !!coverage && characters.some((character) => !coverage.has(character))
  }

  loadedData(family: string, style: string): ArrayBuffer | null {
    return this.loadedFamilies.get(`${family}|${style}`) ?? null
  }

  /** Axis coordinates for `style` when the loaded face is a variable font, otherwise `null`. */
  namedInstanceVariations(family: string, style: string): FontVariation[] | null {
    const data = this.loadedData(family, style)
    if (!data) return null
    let byStyle = this.instanceVariations.get(data)
    if (!byStyle) {
      byStyle = new Map()
      this.instanceVariations.set(data, byStyle)
    }
    if (!byStyle.has(style)) byStyle.set(style, namedInstanceVariations(data, style))
    return byStyle.get(style) ?? null
  }

  renderFamily(family: string, _style: string): string {
    // CanvasKit can shape metrics but paint no glyphs for some CJK/Arabic faces registered under a
    // synthetic alias. Keep every shard under the font's source family; character-aware remote
    // requests already fetch cumulative coverage before replacing the primary buffer.
    return family
  }

  collectFontKeys(graph: SceneGraph, nodeIds: string[]): Array<[string, string]> {
    return collectGraphFontKeys(graph, nodeIds)
  }

  async ensureCJKFallback(): Promise<string[]> {
    if (this.cjkFallbackFamilies.length > 0) return this.cjkFallbackFamilies
    if (this.cjkFallbackPromise) return this.cjkFallbackPromise

    this.cjkFallbackPromise = this.ensureFallbackFamilies('cjk', this.cjkFallbackFamilies, {
      allowVariableLocalFonts: true
    })
    return this.cjkFallbackPromise
  }

  getCJKFallbackFamilies(): string[] {
    return this.cjkFallbackFamilies
  }

  setCJKFallbackFamily(family: string): void {
    if (!this.cjkFallbackFamilies.includes(family)) {
      this.cjkFallbackFamilies.push(family)
    }
  }

  async ensureArabicFallback(): Promise<string[]> {
    if (this.arabicFallbackFamilies.length > 0) return this.arabicFallbackFamilies
    if (this.arabicFallbackPromise) return this.arabicFallbackPromise

    this.arabicFallbackPromise = this.ensureFallbackFamilies('arabic', this.arabicFallbackFamilies)
    return this.arabicFallbackPromise
  }

  async ensureFallbackPack(
    scripts: FontFallbackScript[] = ['cjk', 'arabic'],
    characters = '',
    signal?: AbortSignal
  ): Promise<Partial<Record<FontFallbackScript, string[]>>> {
    signal?.throwIfAborted()
    const result: Partial<Record<FontFallbackScript, string[]>> = {}
    await Promise.all(
      scripts.map(async (script) => {
        signal?.throwIfAborted()
        const target = this.fallbackFamiliesFor(script)
        if (signal) {
          result[script] = await this.ensureFallbackFamilies(
            script,
            target,
            { allowVariableLocalFonts: script === 'cjk' },
            characters,
            signal
          )
        } else if (script === 'arabic' && !characters) {
          result[script] = await this.ensureArabicFallback()
        } else if (script === 'cjk' && !characters) {
          result[script] = await this.ensureCJKFallback()
        } else {
          result[script] = await this.ensureFallbackFamilies(script, target, {}, characters)
        }
      })
    )
    signal?.throwIfAborted()
    return result
  }

  getArabicFallbackFamilies(): string[] {
    return this.arabicFallbackFamilies
  }

  /** The faces symbols a text's own font lacks are drawn with, as Figma draws them. */
  getSymbolFallbackFamilies(): string[] {
    return this.symbolFallbackFamilies
  }

  /**
   * Every fallback family loaded, in the order the renderer tries them after a text's own font:
   * Arabic, then CJK, then symbols.
   */
  fallbackFamilies(): string[] {
    return [
      ...this.arabicFallbackFamilies,
      ...this.cjkFallbackFamilies,
      ...this.symbolFallbackFamilies
    ]
  }

  private fallbackFamiliesFor(script: FontFallbackScript): string[] {
    if (script === 'arabic') return this.arabicFallbackFamilies
    if (script === 'symbols') return this.symbolFallbackFamilies
    return this.cjkFallbackFamilies
  }

  setArabicFallbackFamily(family: string): void {
    if (!this.arabicFallbackFamilies.includes(family)) {
      this.arabicFallbackFamilies.push(family)
    }
  }

  private async ensureFallbackFamilies(
    script: FontFallbackScript,
    targetFamilies: string[],
    options: { allowVariableLocalFonts?: boolean } = {},
    characters = '',
    signal?: AbortSignal
  ): Promise<string[]> {
    signal?.throwIfAborted()
    const manifest = fontFallbackEntry(script, this.fallbackUserAgent)

    for (const family of manifest.localFamilies) {
      signal?.throwIfAborted()
      // A face loaded before, installed or downloaded, keeps the source it was loaded from.
      const loaded = this.loadedFamilies.has(`${family}|Regular`)
      const buffer = await this.localFallbackFont(family, options.allowVariableLocalFonts)
      if (
        buffer &&
        (loaded || this.registerAndCache(family, 'Regular', buffer, 'fallback')) &&
        !targetFamilies.includes(family)
      ) {
        targetFamilies.push(family)
      }
    }

    if (targetFamilies.length === 0 || characters) {
      const results = await Promise.allSettled(
        manifest.remoteFamilies.map(async (family) => {
          signal?.throwIfAborted()
          const data = await this.loadRemoteFont(family, 'Regular', characters, signal)
          signal?.throwIfAborted()
          return data ? family : null
        })
      )
      for (const result of results) {
        if (
          result.status === 'fulfilled' &&
          result.value &&
          !targetFamilies.includes(result.value)
        ) {
          targetFamilies.push(result.value)
        }
      }
    }

    return targetFamilies
  }

  /**
   * An installed fallback face, read once: every text that needs the script asks for it, often
   * all at once, and a CJK face is tens of megabytes, so reading it per request exhausts memory.
   */
  private localFallbackFont(
    family: string,
    allowVariable: boolean | undefined
  ): Promise<ArrayBuffer | null> {
    const key = `${family}|Regular`
    const loaded = this.loadedFamilies.get(key)
    if (loaded) return Promise.resolve(loaded)
    let pending = this.localFallbackReads.get(key)
    if (!pending) {
      pending = (async () =>
        (await this.loadHostFont(family, 'Regular')) ??
        (await this.findLocalFont(family, undefined, { allowVariable })))()
      this.localFallbackReads.set(key, pending)
    }
    return pending
  }

  private async loadHostFont(family: string, style: string): Promise<ArrayBuffer | null> {
    if (!this.hostFontLoader) return null
    const key = `${family}|${style}`
    try {
      const data = await this.hostFontLoader(family, style)
      if (data) this.unavailableFaces.delete(key)
      return data
    } catch (e) {
      if (e instanceof UnsupportedFontFormatError) {
        this.unavailableFaces.set(key, e.reason)
        return null
      }
      console.warn(`Host fallback font load failed for "${family}" ${style}:`, e)
      return null
    }
  }

  private async readDownloadedFont(
    family: string,
    style: string,
    characters = ''
  ): Promise<ArrayBuffer | null> {
    if (!this.downloadedFontCache) return null
    try {
      return await this.downloadedFontCache.read(family, style, characters)
    } catch (e) {
      console.warn(`Downloaded font cache read failed for "${family}" ${style}:`, e)
      return null
    }
  }

  private async writeDownloadedFont(
    family: string,
    style: string,
    data: ArrayBuffer,
    characters = ''
  ): Promise<void> {
    if (!this.downloadedFontCache) return
    try {
      await this.downloadedFontCache.write(family, style, data, characters)
    } catch (e) {
      console.warn(`Downloaded font cache write failed for "${family}" ${style}:`, e)
    }
  }

  private async findLocalFont(
    family: string,
    style?: string,
    options: FindLocalFontOptions = {}
  ): Promise<ArrayBuffer | null> {
    if (!IS_BROWSER || !window.queryLocalFonts) return null
    if (this.localFontAccessState !== 'granted') return null
    try {
      const fonts = await window.queryLocalFonts()
      const match = chooseLocalFontMatch(fonts, family, style)
      if (!match) return null
      const blob: Blob = await match.blob()
      const buffer = await blob.arrayBuffer()
      if (!options.allowVariable && isVariableFont(buffer)) return null
      return buffer
    } catch (e) {
      console.warn(`Local font access failed for "${family}" ${style ?? ''}:`, e)
      return null
    }
  }

  private registerSupplemental(family: string, style: string, buffer: ArrayBuffer): void {
    const key = `${family}|${style}`
    const supplemental = this.supplementalFamilyData.get(key) ?? []
    if (supplemental.includes(buffer)) return
    supplemental.push(buffer)
    this.supplementalFamilyData.set(key, supplemental)
    this.registerFontInCanvasKit(family, buffer)
    this.registerFontInBrowser(family, style, buffer)
  }

  private registerAndCache(
    family: string,
    style: string,
    buffer: ArrayBuffer,
    source?: FontLoadedSource
  ): ArrayBuffer | null {
    const key = `${family}|${style}`
    const existing = this.loadedFamilies.get(key)
    if (existing === buffer) {
      if (source) this.loadedFamilySources.set(key, source)
      this.registerFontInCanvasKit(family, buffer)
      return buffer
    }
    if (existing) this.registerSupplemental(family, style, existing)
    this.loadedFamilies.set(key, buffer)
    if (source) this.loadedFamilySources.set(key, source)
    this.registerFontInCanvasKit(family, buffer)
    this.registerFontInBrowser(family, style, buffer)
    return buffer
  }

  private registerFontInCanvasKit(family: string, data: ArrayBuffer): boolean {
    let registered = false
    for (const provider of this.fontProviders) {
      registered = this.registerFontInProvider(provider, family, data) || registered
    }
    return registered
  }

  private registerFontInProvider(
    provider: TypefaceFontProvider,
    family: string,
    data: ArrayBuffer
  ): boolean {
    if (data.byteLength < 4) return false
    const registrations = this.providerRegistrations.get(provider) ?? new Map()
    const registeredData = registrations.get(family)
    if (registeredData?.has(data)) return true
    try {
      provider.registerFont(data, family)
      const familyRegistrations = registeredData ?? new Set<ArrayBuffer>()
      familyRegistrations.add(data)
      registrations.set(family, familyRegistrations)
      this.providerRegistrations.set(provider, registrations)
      this.registrationGeneration++
      return true
    } catch {
      return false
    }
  }

  /**
   * Every face handed to the browser so far. Documents of their own, such as the DOM scene's
   * artboard iframes, have their own font sets and add these themselves.
   */
  loadedBrowserFaces(): readonly BrowserFontFace[] {
    return this.browserFaces
  }

  /**
   * The faces handed to the browser that belong on a page of a document using `interVersion`,
   * under the families the page names: its Inter is `Inter`, and the other Inter is left out.
   */
  browserFacesFor(interVersion: InterVersion): BrowserFontFace[] {
    return this.browserFaces.flatMap((face) => browserFaceFor(face, interVersion) ?? [])
  }

  /** Calls `listener` for each face handed to the browser from now on. */
  onBrowserFace(listener: (face: BrowserFontFace) => void): () => void {
    this.browserFaceListeners.add(listener)
    return () => this.browserFaceListeners.delete(listener)
  }

  /** Makes a face available to the page's own text, such as fields over canvas labels. */
  registerFontInBrowser(family: string, style: string, data: ArrayBuffer) {
    const weight = styleToWeight(style)
    const italic = style.toLowerCase().includes('italic') ? 'italic' : 'normal'
    this.addBrowserFace({ family, weight: String(weight), style: italic, data })
  }

  /**
   * Hands a face to the browser as it is: `weight` may be a range, such as a variable font's
   * `200 900`, so text draws at the exact weight it asks for. Artboards receive it too.
   */
  addBrowserFace(face: BrowserFontFace) {
    if (!IS_BROWSER) return
    // One file can be several faces: a variable font serves each weight it covers.
    const same = (known: BrowserFontFace) =>
      known.data === face.data &&
      known.family === face.family &&
      known.weight === face.weight &&
      known.style === face.style &&
      known.unicodeRange === face.unicodeRange
    if (!this.browserFaces.some(same)) {
      this.browserFaces.push(face)
      for (const listener of this.browserFaceListeners) listener(face)
    }
    const loaded = new FontFace(face.family, face.data, {
      weight: face.weight,
      style: face.style,
      ...(face.unicodeRange ? { unicodeRange: face.unicodeRange } : {})
    })
    loaded
      .load()
      .then(() => document.fonts.add(loaded))
      .catch(() => {
        console.warn(`Failed to load font "${face.family}" (${face.weight} ${face.style})`)
      })
  }
}

/**
 * A face handed to the browser as a page of a document using `interVersion` names it, or null
 * when it is the Inter that document does not use.
 */
export function browserFaceFor(
  face: BrowserFontFace,
  interVersion: InterVersion
): BrowserFontFace | null {
  if (!fontFamilyServesInter(face.family, interVersion)) return null
  const family = cssFontFamily(face.family)
  return family === face.family ? face : { ...face, family }
}

export const fontManager = new FontManager()
