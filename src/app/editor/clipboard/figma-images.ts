import { uniq } from 'es-toolkit'
import * as v from 'valibot'

import { computeImageHash } from '@kalka/scene-graph/images'

import { tauriFetch } from '@/app/tauri/http'

type Fetch = (input: string, init: RequestInit) => Promise<Response>

/** How many images are downloaded at once. */
const AT_ONCE = 6
const TIMEOUT_MS = 15_000

/** Figma's answer: where to download each image, by its hash. It may leave some out. */
const DownloadLinks = v.pipe(
  v.object({
    error: v.optional(v.unknown()),
    status: v.optional(v.unknown()),
    meta: v.object({ s3_urls: v.record(v.string(), v.unknown()) })
  }),
  v.check(({ error, status }) => error !== true && (typeof status !== 'number' || status === 200)),
  v.transform(({ meta }) => new Map(Object.entries(meta.s3_urls)))
)

async function downloadLinks(file: string, hashes: string[], request: Fetch) {
  const response = await request(
    `https://www.figma.com/file/${encodeURIComponent(file)}/image/batch`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sha1s: hashes, needs_compressed_textures: false })
    }
  )
  if (!response.ok) throw new Error(`Figma image request failed with status ${response.status}`)
  const answer = v.safeParse(DownloadLinks, await response.json())
  if (!answer.success) throw new Error('Figma returned an invalid image response')
  return answer.output
}

async function download(link: string, hash: string, request: Fetch): Promise<Uint8Array> {
  const response = await request(link, {})
  if (!response.ok) throw new Error(`status ${response.status}`)
  const image = new Uint8Array(await response.arrayBuffer())
  if (computeImageHash(image) !== hash.toLowerCase()) throw new Error('SHA-1 mismatch')
  return image
}

/**
 * Downloads the images of layers copied in Figma, which the copy only names by their hash. One
 * that cannot be had, or is not the one named, is left out.
 */
export async function resolveFigmaClipboardImages(
  fileKey: string,
  hashes: string[],
  fetcher: Fetch = tauriFetch,
  timeoutMs = TIMEOUT_MS
): Promise<ReadonlyMap<string, Uint8Array>> {
  const images = new Map<string, Uint8Array>()
  if (hashes.length === 0) return images
  const request: Fetch = (input, init) =>
    fetcher(input, { ...init, signal: AbortSignal.timeout(timeoutMs) })

  const wanted = uniq(hashes)
  const links = await downloadLinks(fileKey, wanted, request)
  const downloadNext = async (): Promise<void> => {
    for (let hash = wanted.shift(); hash !== undefined; hash = wanted.shift()) {
      const link = links.get(hash)
      if (typeof link !== 'string' || !link) continue
      try {
        images.set(hash, await download(link, hash, request))
      } catch (error) {
        console.warn(`Failed to fetch pasted Figma image ${hash}`, error)
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, downloadNext))
  return images
}
