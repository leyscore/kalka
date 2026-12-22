import { uniq } from 'es-toolkit/array'

import { IS_BROWSER } from '#core/constants'
import { parseFontStyle } from '#core/text/font/style'

import { normalizedCoverageText, webFontSubsetsForText } from './coverage'
import { fontsourceVariableURL, webFontFiles, type WebFontFile } from './files'
import { knownOpticalSizes, loadGoogleOpticalSizes, type AxisRange } from './google-axes'
import { ProviderFetch, untilAborted, type WebFontFetch } from './provider-fetch'
import { createProviderUnifont, type WebFontResolveOptions, type WebUnifont } from './providers'
import {
  DEFAULT_WEB_FONT_PROVIDER_SETTINGS,
  WEB_FONT_PROVIDER_IDS,
  type WebFontProviderId
} from './settings'

export interface ResolvedWebFont {
  /** The family's main file first, then the ones for its other scripts. */
  buffers: ArrayBuffer[]
  provider: WebFontProviderId
}

interface FontRequest {
  provider: WebFontProviderId
  family: string
  style: string
  characters: string
}

const requestKey = ({ provider, family, style, characters }: FontRequest) =>
  [provider, family, style, characters].join('\0')

/** Finds and downloads fonts from the font services that are on. */
export class WebFontResolver {
  #settings: Partial<Record<WebFontProviderId, boolean>> = DEFAULT_WEB_FONT_PROVIDER_SETTINGS
  readonly #fetch = new ProviderFetch()
  readonly #clients = new Map<WebFontProviderId, Promise<WebUnifont>>()
  readonly #families = new Map<WebFontProviderId, Promise<string[]>>()
  /** Requests under way, so the same one made twice downloads once. */
  readonly #downloads = new Map<string, Promise<ArrayBuffer[]>>()
  /** Requests that found nothing, not made again until reset. */
  readonly #missing = new Map<string, FontRequest>()
  #opticalSizes: Promise<Map<string, AxisRange>> | null = null

  setEnabled(settings: Partial<Record<WebFontProviderId, boolean>>): void {
    this.#settings = settings
    this.#missing.clear()
  }

  enabledProviders(): WebFontProviderId[] {
    return WEB_FONT_PROVIDER_IDS.filter((provider) => this.#settings[provider] === true)
  }

  setRemoteFetch(fetcher: WebFontFetch | null): void {
    this.#fetch.remote = fetcher
    this.#opticalSizes = null
    for (const known of [this.#clients, this.#families, this.#missing]) known.clear()
  }

  /** How font services are reached here: the host's fetch, which may bound or proxy it. */
  fetcher(): WebFontFetch {
    return this.#fetch.fetch
  }

  resetFailures(family?: string, style?: string): void {
    for (const [key, missing] of this.#missing) {
      if (family && missing.family !== family) continue
      if (family && style && missing.style !== style) continue
      this.#missing.delete(key)
    }
  }

  /** A page cannot read the services' answers itself: the host has to fetch them for it. */
  get #reachable(): boolean {
    return typeof fetch !== 'undefined' && (!IS_BROWSER || this.#fetch.remote !== null)
  }

  preloadFamilies(): void {
    if (!this.#reachable) return
    for (const provider of this.enabledProviders()) void this.listFamilies(provider)
  }

  /** The families a service has, in alphabetical order; none when it cannot be read. */
  listFamilies(provider: WebFontProviderId): Promise<string[]> {
    const listed = this.#families.get(provider) ?? this.#readFamilies(provider)
    this.#families.set(provider, listed)
    return listed
  }

  async #readFamilies(provider: WebFontProviderId): Promise<string[]> {
    if (!this.#reachable) return []
    try {
      const client = await this.#client(provider)
      const families = await this.#fetch.run(() => client.listFonts())
      return uniq(families ?? []).sort((a, b) => a.localeCompare(b))
    } catch {
      return []
    }
  }

  /** The files of the first of `families` a service has, with glyphs for `characters`. */
  async fetchFont(
    families: string[],
    style: string,
    { characters = '', signal }: { characters?: string; signal?: AbortSignal } = {}
  ): Promise<ResolvedWebFont | null> {
    signal?.throwIfAborted()
    if (!this.#reachable) return null
    const covered = normalizedCoverageText(characters)
    const providers = this.enabledProviders()
    for (const family of families) {
      for (const provider of providers) {
        const buffers = await this.#request(
          { provider, family, style, characters: covered },
          signal
        )
        if (buffers.length > 0) return { buffers, provider }
        signal?.throwIfAborted()
      }
    }
    return null
  }

  async #request(request: FontRequest, signal?: AbortSignal): Promise<ArrayBuffer[]> {
    const key = requestKey(request)
    if (this.#missing.has(key)) return []
    // A request that can be cancelled is its caller's own: the others would lose it.
    const download =
      (signal ? undefined : this.#downloads.get(key)) ?? this.#download(request, signal)
    if (!signal) this.#downloads.set(key, download)
    try {
      const files = await download
      if (files.length === 0 && !signal?.aborted) this.#missing.set(key, request)
      return files
    } finally {
      if (!signal) this.#downloads.delete(key)
    }
  }

  async #download(request: FontRequest, signal?: AbortSignal): Promise<ArrayBuffer[]> {
    const { provider, family } = request
    try {
      const client = await untilAborted(this.#client(provider), signal)
      const options = await this.#options(request)
      const found = await this.#fetch.run(() => client.resolveFont(family, options), signal)
      signal?.throwIfAborted()
      // A browser draws a family with optical sizes from its variable file, at every size.
      const variable = IS_BROWSER && (await this.#googleOpticalSizes()).has(family)
      const files = await Promise.all(
        webFontFiles(found, variable).map((file) => this.#read(file, variable, signal))
      )
      return files.filter((data) => data !== null)
    } catch (error) {
      if (signal?.aborted) throw error
      return []
    }
  }

  async #read(
    { source, init }: WebFontFile,
    variable: boolean,
    signal?: AbortSignal
  ): Promise<ArrayBuffer | null> {
    const request = { ...init, signal }
    const variableURL = variable ? fontsourceVariableURL(source.url) : null
    const preferred = variableURL
      ? await this.#fetch.fetch(variableURL, request).catch(() => null)
      : null
    const response = preferred?.ok ? preferred : await this.#fetch.fetch(source.url, request)
    return response.ok ? response.arrayBuffer() : null
  }

  #client(provider: WebFontProviderId): Promise<WebUnifont> {
    const client =
      this.#clients.get(provider) ?? this.#fetch.run(() => createProviderUnifont(provider))
    this.#clients.set(provider, client)
    return client
  }

  async #options({ provider, family, style, characters }: FontRequest) {
    const { weight, italic } = parseFontStyle(style)
    const options: WebFontResolveOptions = {
      weights: [String(weight)],
      styles: [italic ? 'italic' : 'normal'],
      formats: ['ttf', 'otf', 'woff2', 'woff'],
      subsets: webFontSubsetsForText(characters)
    }
    if (provider !== 'google') return options
    // Google cuts a file down to the characters asked for, and serves optical sizes on request.
    const opsz = (await this.#googleOpticalSizes()).get(family)
    if (!characters && !opsz) return options
    const experimental: { glyphs?: string[]; variableAxis?: { opsz: AxisRange[] } } = {}
    if (characters) experimental.glyphs = [characters]
    if (opsz) experimental.variableAxis = { opsz: [opsz] }
    return { ...options, options: { google: { experimental } } }
  }

  /** Google's optical size ranges, read once; none when the metadata cannot be read. */
  #googleOpticalSizes(): Promise<Map<string, AxisRange>> {
    // A page cannot read Google's metadata across origins: it takes the families known to have
    // the axis instead of logging a refused request.
    this.#opticalSizes ??= IS_BROWSER
      ? Promise.resolve(knownOpticalSizes())
      : loadGoogleOpticalSizes((url) => this.#fetch.fetch(url)).catch(() => new Map())
    return this.#opticalSizes
  }
}
