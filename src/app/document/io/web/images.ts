import { fromUint8Array } from 'js-base64'

import { imageExtension } from '@kalka/scene-graph/images'

// The pictures of a web page opened from its link. The import keeps only a picture whose bytes
// the document carries, so each `<img>` the page shows is read now and written into the page as
// a `data:` URL; a format the canvas does not decode, such as SVG or AVIF, is drawn as a PNG.

/** How many pictures a page may bring in, how large each may be, and all of them together. */
const MAX_IMAGES = 160
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_TOTAL_IMAGE_BYTES = 96 * 1024 * 1024
/** How many pictures are read at once. */
const PARALLEL_READS = 8
/** The width a `srcset` candidate should reach: a desktop column at twice the pixel density. */
const PREFERRED_WIDTH = 1600
/** The density a `srcset` of `1x, 2x` candidates should reach. */
const PREFERRED_DENSITY = 2
/** The longest edge a picture redrawn as a PNG may have. */
const MAX_RASTER_EDGE = 4096

/** Formats the canvas decodes as they come. */
const DECODED_FORMATS = new Set(['png', 'jpg', 'gif', 'webp'])
const MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml'
}

type Fetcher = (input: URL, init?: RequestInit) => Promise<Response>

interface Candidate {
  address: string
  width?: number
  density?: number
}

/**
 * The candidates of a `srcset`, each its address and descriptors. A comma followed by a space or
 * a new address ends one; any other belongs to the address, as in `/w_640,q_80/a.jpg`.
 */
export function srcsetEntries(srcset: string): string[][] {
  return srcset
    .split(/,\s+|,(?=[a-z][a-z0-9+.-]*:|\/)/i)
    .map((entry) => entry.trim().split(/\s+/))
    .filter(([address]) => Boolean(address))
}

function parseSrcset(srcset: string): Candidate[] {
  return srcsetEntries(srcset).map(([address = '', descriptor = '']) => {
    const value = Number.parseFloat(descriptor)
    if (descriptor.endsWith('w') && Number.isFinite(value)) return { address, width: value }
    if (descriptor.endsWith('x') && Number.isFinite(value)) return { address, density: value }
    return { address, density: 1 }
  })
}

/**
 * The `srcset` candidate a sharp import wants: the narrowest at least as wide as a desktop column
 * at twice its density, or the widest there is; by density, the same with `2x`.
 */
export function pickSrcsetCandidate(srcset: string): string | null {
  const candidates = parseSrcset(srcset)
  if (candidates.length === 0) return null
  const measure = (candidate: Candidate) =>
    candidate.width ?? (candidate.density ?? 1) * (PREFERRED_WIDTH / PREFERRED_DENSITY)
  const sorted = candidates.toSorted((a, b) => measure(a) - measure(b))
  const enough = sorted.find((candidate) => measure(candidate) >= PREFERRED_WIDTH)
  return (enough ?? sorted.at(-1))?.address ?? null
}

function isRealAddress(address: string | null | undefined): address is string {
  return Boolean(address?.trim()) && !/^(data|blob|about|javascript):/i.test(address?.trim() ?? '')
}

/**
 * The address of the picture an `<img>` shows: its best `srcset` candidate, its `src`, or the
 * address a lazy loader keeps for later. Null when it already carries its bytes or names none.
 */
export function imageAddress(attributes: {
  src?: string | null
  srcset?: string | null
  lazy?: string | null
  lazySrcset?: string | null
}): string | null {
  const srcset = attributes.srcset || attributes.lazySrcset
  const fromSet = srcset ? pickSrcsetCandidate(srcset) : null
  for (const address of [fromSet, attributes.src, attributes.lazy]) {
    if (isRealAddress(address)) return address.trim()
  }
  return null
}

/** The format a picture's bytes are in, from the bytes first and the reply's type second. */
export function imageFormat(bytes: Uint8Array, contentType: string | null): string | null {
  const sniffed = imageExtension(bytes)
  if (sniffed !== 'bin') return sniffed
  const type = contentType?.split(';')[0]?.trim().toLowerCase()
  const known = Object.entries(MIME_TYPES).find(([, mime]) => mime === type)
  return known ? known[0] : null
}

async function readImageBytes(
  address: URL,
  fetcher: Fetcher,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array<ArrayBuffer>; format: string } | null> {
  try {
    const response = await fetcher(address, {
      credentials: 'omit',
      signal,
      headers: { Accept: 'image/webp,image/png,image/jpeg,image/svg+xml,image/*;q=0.8' }
    })
    if (!response.ok) return null
    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) return null
    const format = imageFormat(bytes, response.headers.get('content-type'))
    return format ? { bytes, format } : null
  } catch {
    // A picture that cannot be read leaves its box empty, never the page unopened.
    signal?.throwIfAborted()
    return null
  }
}

interface Raster {
  url: string
  /** The size the picture has on its own, which the page lays it out at when no CSS sizes it. */
  width: number
  height: number
}

/** A picture the canvas cannot decode, drawn by the browser into a PNG at twice its size. */
async function rasterize(bytes: Uint8Array<ArrayBuffer>, format: string): Promise<Raster | null> {
  const blob = new Blob([bytes], { type: MIME_TYPES[format] ?? 'application/octet-stream' })
  const objectURL = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = objectURL
    await image.decode()
    // An SVG with no size of its own lays out at the size a browser gives a replaced element.
    const width = image.naturalWidth || 300
    const height = image.naturalHeight || 150
    const scale = Math.min(2, MAX_RASTER_EDGE / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { url: canvas.toDataURL('image/png'), width, height }
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(objectURL)
  }
}

async function inParallel<T>(items: T[], limit: number, run: (item: T) => Promise<void>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++]
      if (item !== undefined) await run(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/**
 * Writes each picture the page shows into it as a `data:` URL, read from the address the page
 * names, already absolute. The `<img>` keeps the one picture: its `srcset`, its lazy loader's
 * addresses and the `<source>`s of its `<picture>` go, so the page lays out what the layer draws.
 */
export async function inlinePageImages(
  page: Document,
  base: URL,
  fetcher: Fetcher,
  signal?: AbortSignal
): Promise<void> {
  const images = [...page.querySelectorAll('img')].slice(0, MAX_IMAGES)
  let total = 0
  await inParallel(images, PARALLEL_READS, async (image) => {
    const address = imageAddress({
      src: image.getAttribute('src'),
      srcset: image.getAttribute('srcset'),
      lazy: image.getAttribute('data-src'),
      lazySrcset: image.getAttribute('data-srcset')
    })
    if (!address) return
    let url: URL
    try {
      url = new URL(address, base)
    } catch {
      return
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return
    const read = await readImageBytes(url, fetcher, signal)
    if (!read || total + read.bytes.byteLength > MAX_TOTAL_IMAGE_BYTES) return
    total += read.bytes.byteLength
    if (DECODED_FORMATS.has(read.format)) {
      image.setAttribute(
        'src',
        `data:${MIME_TYPES[read.format]};base64,${fromUint8Array(read.bytes)}`
      )
    } else {
      const raster = await rasterize(read.bytes, read.format)
      if (!raster) return
      image.setAttribute('src', raster.url)
      // The PNG is drawn at twice the size: the page keeps laying it out at the size it had.
      if (!image.hasAttribute('width') && !image.hasAttribute('height')) {
        image.setAttribute('width', String(raster.width))
        image.setAttribute('height', String(raster.height))
      }
    }
    for (const attribute of ['srcset', 'sizes', 'data-src', 'data-srcset']) {
      image.removeAttribute(attribute)
    }
    const picture = image.parentElement
    if (picture?.localName === 'picture') {
      for (const source of picture.querySelectorAll(':scope > source')) source.remove()
    }
  })
  signal?.throwIfAborted()
}

/** A picture a style names, `url("https://…")`, as the browser writes it back. */
const STYLE_IMAGE = /url\(\s*(["']?)(https?:[^"')]+)\1\s*\)/g

/**
 * Writes each picture an element's own style names, a background or a mask, into it as a `data:`
 * URL, as `inlinePageImages` does for `<img>`: a copy of a page made in a browser carries its
 * styles on its elements, and keeps a link where the page could not read the picture itself.
 */
export async function inlineStyleImages(
  page: Document,
  fetcher: Fetcher,
  signal?: AbortSignal
): Promise<void> {
  const styled = [...page.querySelectorAll('[style*="url("]')]
  const addresses = new Set<string>()
  for (const element of styled)
    for (const match of (element.getAttribute('style') ?? '').matchAll(STYLE_IMAGE))
      if (match[2]) addresses.add(match[2])
  const files = new Map<string, string>()
  let total = 0
  await inParallel([...addresses].slice(0, MAX_IMAGES), PARALLEL_READS, async (address) => {
    let url: URL
    try {
      url = new URL(address)
    } catch {
      return
    }
    const read = await readImageBytes(url, fetcher, signal)
    if (!read || total + read.bytes.byteLength > MAX_TOTAL_IMAGE_BYTES) return
    total += read.bytes.byteLength
    const data = DECODED_FORMATS.has(read.format)
      ? `data:${MIME_TYPES[read.format]};base64,${fromUint8Array(read.bytes)}`
      : (await rasterize(read.bytes, read.format))?.url
    if (data) files.set(address, data)
  })
  signal?.throwIfAborted()
  for (const element of styled) {
    const style = element.getAttribute('style') ?? ''
    const inlined = style.replace(STYLE_IMAGE, (match, quote: string, address: string) => {
      const data = files.get(address)
      return data ? `url(${quote || '"'}${data}${quote || '"'})` : match
    })
    if (inlined !== style) element.setAttribute('style', inlined)
  }
}
