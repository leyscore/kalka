import { uniqBy } from 'es-toolkit/array'

import { IS_BROWSER } from '#core/constants'

import {
  UnsupportedFontFormatError,
  type FontInfo,
  type FontUnavailableReason,
  type HostFontLoader,
  type LocalFontAccessState
} from './sources'
import { chooseLocalFontMatch } from './style'
import { isVariableFont } from './variation'

const faceName = (family: string, style: string) => `${family}|${style}`

/** The computer's fonts, read by the desktop app or, with permission, by the browser. */
export class InstalledFonts {
  access: LocalFontAccessState = IS_BROWSER ? 'prompt' : 'unsupported'
  #listed: FontInfo[] | null = null
  #host: HostFontLoader | null = null
  readonly #unavailable = new Map<string, FontUnavailableReason>()
  /** Fallback faces read or being read, by family. */
  readonly #fallbacks = new Map<string, Promise<ArrayBuffer | null>>()

  setHost(host: HostFontLoader | null): void {
    this.#host = host
    this.#fallbacks.clear()
  }

  /** Why the host could not load a face, when it said. */
  unavailable(family: string, style: string): FontUnavailableReason | null {
    return this.#unavailable.get(faceName(family, style)) ?? null
  }

  /** Forgets that a face could not be loaded, now that it is. */
  available(family: string, style: string): void {
    this.#unavailable.delete(faceName(family, style))
  }

  /** The fonts listed when access was last asked for, asking now if it never was. */
  async list(): Promise<FontInfo[]> {
    return this.#listed ?? this.request()
  }

  /** Asks the browser for the computer's fonts, which may ask the person. */
  async request(): Promise<FontInfo[]> {
    let fonts: FontInfo[] = []
    if (!IS_BROWSER || !window.queryLocalFonts) this.access = 'unsupported'
    else {
      try {
        const queried = await window.queryLocalFonts()
        fonts = uniqBy(queried, (font) => faceName(font.family, font.style)).map(
          ({ family, fullName, style, postscriptName }) => ({
            family,
            fullName,
            style,
            postscriptName
          })
        )
        this.access = 'granted'
        this.#fallbacks.clear()
      } catch {
        this.access = 'denied'
      }
    }
    this.#listed = fonts
    return fonts
  }

  /** A face from the host, or else a static one the browser may read. */
  async read(family: string, style: string): Promise<ArrayBuffer | null> {
    return (await this.#fromHost(family, style)) ?? this.#fromBrowser(family, style, false)
  }

  /**
   * An installed fallback face, read once: every text that needs the script asks for it, often
   * all at once, and a CJK face is tens of megabytes, so reading it per request exhausts memory.
   */
  readFallback(family: string, allowVariable: boolean): Promise<ArrayBuffer | null> {
    const known = this.#fallbacks.get(family)
    if (known) return known
    const read = this.#fromHost(family, 'Regular').then(
      (data) => data ?? this.#fromBrowser(family, undefined, allowVariable)
    )
    this.#fallbacks.set(family, read)
    return read
  }

  async #fromHost(family: string, style: string): Promise<ArrayBuffer | null> {
    if (!this.#host) return null
    try {
      const data = await this.#host(family, style)
      if (data) this.available(family, style)
      return data
    } catch (error) {
      if (error instanceof UnsupportedFontFormatError)
        this.#unavailable.set(faceName(family, style), error.reason)
      else console.warn(`The host could not read the font "${family}" ${style}:`, error)
      return null
    }
  }

  async #fromBrowser(
    family: string,
    style: string | undefined,
    allowVariable: boolean
  ): Promise<ArrayBuffer | null> {
    if (!IS_BROWSER || !window.queryLocalFonts || this.access !== 'granted') return null
    try {
      const font = chooseLocalFontMatch(await window.queryLocalFonts(), { family, style })
      if (!font) return null
      const data = await (await font.blob()).arrayBuffer()
      return allowVariable || !isVariableFont(data) ? data : null
    } catch (error) {
      console.warn(`Could not read the installed font "${family}" ${style ?? ''}:`, error)
      return null
    }
  }
}
