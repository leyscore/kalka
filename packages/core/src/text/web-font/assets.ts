import { sortBy, uniqBy } from 'es-toolkit/array'
import type { FontFaceData, RemoteFontSource } from 'unifont'

import type { WebFontFaceAsset, WebFontFaceRequest } from '@kalka/dom-css/export'
import { DEFAULT_FONT_FAMILY, FIGMA_INTER_VERSION, type InterVersion } from '@kalka/scene-graph'

import { weightToStyle } from '#core/text/font/style'
import { fontManager } from '#core/text/fonts'
import { inter3FontURL } from '#core/text/inter'
import { unicodeRangeCovers } from '#core/text/unicode-range'

import { webFontSubsetsForText } from './coverage'
import type { WebFontFetch } from './provider-fetch'
import { createProviderUnifont, isRemoteFontSource } from './providers'
import { WEB_FONT_PROVIDER_IDS, type WebFontProviderId } from './settings'

export interface ExportWebFontFaceAssetsOptions {
  fonts: WebFontFaceRequest[]
  assetBasePath?: string
  fetcher?: WebFontFetch
  /**
   * The Inter of the document the fonts are for: a document keeping Figma's Inter 3.19 ships
   * Kalka's own files of it as `Inter`, since the providers serve a later Inter.
   */
  interVersion?: InterVersion
  /**
   * The characters the faces draw. A provider splits a family by script, so each file holding
   * one of them ships, with its `unicode-range`; without it, the Latin file alone ships.
   */
  text?: string
}

type FaceStyle = Required<Pick<WebFontFaceRequest, 'family' | 'weight' | 'style'>>

interface RemoteFace {
  source: RemoteFontSource
  face: FontFaceData
}

const FORMATS: Partial<Record<string, [WebFontFaceAsset['format'], extension: string]>> = {
  woff2: ['woff2', 'woff2'],
  woff: ['woff', 'woff'],
  opentype: ['opentype', 'otf'],
  otf: ['opentype', 'otf']
}

/** A family's name as its exported files start with it. */
export function slugFontFamily(family: string): string {
  return family
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '')
}

function filePath(folder: string, { family, weight, style }: FaceStyle, ending: string): string {
  return `${folder}/${slugFontFamily(family)}-${weight}-${style}${ending}`
}

/**
 * The files of a face that draw `text`: each one whose `unicode-range` holds a character of it,
 * or the first when none says what it holds.
 */
export function remoteFacesForText<T extends { face: { unicodeRange?: string[] } }>(
  faces: readonly T[],
  text: string
): T[] {
  const codePoints = Array.from(new Set(text), (character) => character.codePointAt(0) ?? 0)
  const drawn = faces.filter(({ face: { unicodeRange = [] } }) =>
    unicodeRange.some((range) =>
      codePoints.some((codePoint) => unicodeRangeCovers(range, codePoint))
    )
  )
  return drawn.length > 0 ? drawn : faces.slice(0, 1)
}

const priorityOf = ({ face }: RemoteFace) => face.meta?.priority ?? 0

/** The files a provider has for a face: those `text` needs, or the Latin one without a text. */
async function findFaces(
  provider: WebFontProviderId,
  { family, weight, style }: FaceStyle,
  text: string | undefined
): Promise<RemoteFace[]> {
  const unifont = await createProviderUnifont(provider)
  const { fonts } = await unifont.resolveFont(family, {
    weights: [String(weight)],
    styles: [style],
    formats: ['woff2', 'woff', 'ttf'],
    subsets: text === undefined ? ['latin'] : webFontSubsetsForText(text)
  })
  const faces = fonts.flatMap((face): RemoteFace[] => {
    const source = face.src.find(isRemoteFontSource)
    return source ? [{ source, face }] : []
  })
  const ranked = sortBy(faces, [priorityOf])
  if (text === undefined || ranked.length === 0) return ranked.slice(0, 1)
  const best = ranked.filter((face) => priorityOf(face) === priorityOf(ranked[0]))
  return uniqBy(remoteFacesForText(best, text), ({ source }) => source.url)
}

/** Downloads a face from one provider, as one file or, split by script, several. */
async function providerAssets(
  provider: WebFontProviderId,
  wanted: FaceStyle,
  folder: string,
  { fetcher = fetch, text }: Pick<ExportWebFontFaceAssetsOptions, 'fetcher' | 'text'>
): Promise<WebFontFaceAsset[]> {
  const faces = await findFaces(provider, wanted, text)
  const downloads = await Promise.all(
    faces.map(async ({ source, face }) => {
      const response = await fetcher(source.url, face.meta?.init)
      if (!response.ok) return []
      return [{ source, face, content: new Uint8Array(await response.arrayBuffer()) }]
    })
  )
  return downloads.flat().map(({ source, face, content }, index) => {
    const [format, extension] = FORMATS[source.format ?? ''] ?? ['truetype', 'ttf']
    const part = index > 0 ? `-${index + 1}` : ''
    return {
      family: wanted.family,
      weight: face.weight ?? wanted.weight,
      style: face.style ?? wanted.style,
      display: face.display,
      stretch: face.stretch,
      unicodeRange: face.unicodeRange,
      format,
      path: filePath(folder, wanted, `${part}.${extension}`),
      content
    }
  })
}

/** Kalka's own Inter 3.19 file for a face, or null when it cannot be read. */
async function inter3Asset(face: FaceStyle, folder: string): Promise<WebFontFaceAsset | null> {
  const url = inter3FontURL(weightToStyle(face.weight, face.style === 'italic'))
  const data = await fontManager.fetchBundledFont(url).catch(() => null)
  if (!data) return null
  return {
    ...face,
    format: 'woff',
    path: filePath(folder, face, '.woff'),
    content: new Uint8Array(data)
  }
}

/** The files an export ships for the faces it names, each from the first provider to have it. */
export async function exportWebFontFaceAssets({
  fonts,
  assetBasePath = 'assets/fonts',
  interVersion,
  ...download
}: ExportWebFontFaceAssetsOptions): Promise<{ assets: WebFontFaceAsset[] }> {
  const wanted = uniqBy(
    fonts.map(({ family, weight, style = 'normal' }): FaceStyle => ({ family, weight, style })),
    ({ family, weight, style }) => `${family}|${weight}|${style}`
  )
  const assets: WebFontFaceAsset[] = []
  for (const face of wanted) {
    const isInter3 = interVersion === FIGMA_INTER_VERSION && face.family === DEFAULT_FONT_FAMILY
    const bundled = isInter3 ? await inter3Asset(face, assetBasePath) : null
    assets.push(...(bundled ? [bundled] : await downloadFace(face, assetBasePath, download)))
  }
  return { assets }
}

async function downloadFace(
  face: FaceStyle,
  folder: string,
  download: Pick<ExportWebFontFaceAssetsOptions, 'fetcher' | 'text'>
): Promise<WebFontFaceAsset[]> {
  for (const provider of WEB_FONT_PROVIDER_IDS) {
    try {
      const assets = await providerAssets(provider, face, folder, download)
      if (assets.length > 0) return assets
    } catch (error) {
      console.warn(`Failed to export ${face.family} from ${provider} fonts`, error)
    }
  }
  return []
}
