import { minBy, uniqBy } from 'es-toolkit/array'
import type { FontFaceData, RemoteFontSource, ResolveFontResult } from 'unifont'

import { isRemoteFontSource } from './providers'

/** A file to download, with what its request needs. */
export interface WebFontFile {
  source: RemoteFontSource
  init?: RequestInit
}

/** How well each format suits both CanvasKit and the browser, the best first. */
const FORMAT_RANKS = new Map([
  ['truetype', 0],
  ['ttf', 0],
  ['opentype', 1],
  ['otf', 1],
  ['woff2', 2],
  ['woff', 3]
])

function bestSource(face: FontFaceData, variable: boolean): RemoteFontSource | undefined {
  return minBy(face.src.filter(isRemoteFontSource), ({ format = '' }) => {
    // Google serves a family's variable axes only as WOFF2; a browser draws it at every optical
    // size, where the TrueType file is one static size.
    if (variable && format === 'woff2') return -1
    return FORMAT_RANKS.get(format) ?? FORMAT_RANKS.size
  })
}

/** The files that draw a resolved family: the best of each face, among the preferred faces. */
export function webFontFiles({ fonts }: ResolveFontResult, variable: boolean): WebFontFile[] {
  const files = fonts.flatMap((face) => {
    const source = bestSource(face, variable)
    return source ? [{ source, init: face.meta?.init, priority: face.meta?.priority ?? 0 }] : []
  })
  const preferred = Math.min(...files.map(({ priority }) => priority))
  return uniqBy(
    files.filter(({ priority }) => priority === preferred),
    ({ source }) => source.url
  )
}

const FONTSOURCE_STATIC_FILE =
  /^(?<family>https:\/\/cdn\.jsdelivr\.net\/fontsource\/fonts\/[a-z0-9-]+)@[^/]+\/(?<subset>[a-z0-9-]+)-\d+-(?<style>normal|italic)\.[a-z0-9]+$/

/**
 * Fontsource's variable file for one of its static files: every registered axis, so the
 * optical size follows the font size and the weight follows `font-weight`.
 */
export function fontsourceVariableURL(url: string): string | null {
  const file = FONTSOURCE_STATIC_FILE.exec(url)?.groups
  return file ? `${file.family}:vf@latest/${file.subset}-standard-${file.style}.woff2` : null
}
