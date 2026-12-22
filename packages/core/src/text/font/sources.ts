import type { WebFontProviderId } from '#core/text/web-font/settings'

/** An installed font, as the browser lists it. */
export type FontInfo = Record<'family' | 'fullName' | 'style' | 'postscriptName', string>

/** Whether the browser lets Kalka read the computer's fonts; `prompt` until it is asked. */
export type LocalFontAccessState = 'unsupported' | 'prompt' | 'granted' | 'denied'

/** Where a family can come from; `project` is a font the document carries itself. */
export type FontFamilySource = 'local' | 'bundled' | 'fallback' | 'project' | WebFontProviderId

/** Where a loaded face came from; `registered` when whoever loaded it did not say. */
export type FontLoadedSource = FontFamilySource | 'cache' | 'registered'

export interface FontFamilyOption {
  family: string
  source: FontFamilySource
}

/** Where the host keeps downloaded fonts, for the next time they are needed. */
export interface DownloadedFontCache {
  read: (family: string, style: string, characters?: string) => Promise<ArrayBuffer | null>
  write: (family: string, style: string, data: ArrayBuffer, characters?: string) => Promise<void>
}

/** Reads one of the computer's fonts; null when it is not installed. */
export type HostFontLoader = (family: string, style: string) => Promise<ArrayBuffer | null>

/** Why an installed face could not be loaded, when the host can tell. */
export type FontUnavailableReason = 'unsupported-format'

/** Thrown by a {@link HostFontLoader} for an installed face whose outlines cannot be drawn. */
export class UnsupportedFontFormatError extends Error {
  override readonly name = 'UnsupportedFontFormatError'
  readonly reason: FontUnavailableReason = 'unsupported-format'

  constructor(family: string, style: string) {
    super(`Font outlines are in an unsupported format: ${family} ${style}`)
  }
}
