import {
  createUnifont,
  providers,
  type FontFaceData,
  type GoogleFamilyOptions,
  type RemoteFontSource,
  type ResolveFontOptions,
  type Unifont
} from 'unifont'

import type { WebFontProviderId } from './settings'

const SERVICES = {
  google: () => providers.google(),
  fontsource: () => providers.fontsource(),
  bunny: () => providers.bunny(),
  fontshare: () => providers.fontshare()
} satisfies Record<WebFontProviderId, unknown>

type WebFontProvider = ReturnType<(typeof SERVICES)[WebFontProviderId]>

/** A client that lists and finds the fonts of one service. */
export type WebUnifont = Unifont<[WebFontProvider]>

export type WebFontResolveOptions = Pick<
  ResolveFontOptions<{ google?: GoogleFamilyOptions }>,
  'weights' | 'styles' | 'formats' | 'subsets' | 'options'
>

export function createProviderUnifont(provider: WebFontProviderId): Promise<WebUnifont> {
  return createUnifont([SERVICES[provider]()], { throwOnError: false })
}

/** Whether a source is a file to download, not a font the reader may have installed. */
export function isRemoteFontSource(
  source: FontFaceData['src'][number]
): source is RemoteFontSource {
  return 'url' in source
}
