import { sumBy } from 'es-toolkit/math'
import * as v from 'valibot'

import type { DownloadedFontCache } from '@kalka/core/text'

import {
  readCacheBytes,
  readCacheJSON,
  removeCachePrefix,
  writeCacheBytes,
  writeCacheJSON
} from '@/app/cache'
import { createTaskQueue } from '@/app/runtime/mutex'

/** Where the desktop app keeps the fonts it downloaded, under its cache. */
const FOLDER = 'font-cache/v1'
const LIST = `${FOLDER}/manifest`
const pathOf = (file: string) => `${FOLDER}/files/${file}`

const DownloadedFont = v.object({
  /** The name of its file in the folder, and what that file must hold. */
  file: v.string(),
  sha256: v.string(),
  byteLength: v.number(),
  family: v.string(),
  style: v.string(),
  updatedAt: v.number()
})
const FontList = v.object({ version: v.literal(1), entries: v.record(v.string(), DownloadedFont) })

export interface DownloadedFontsSummary {
  count: number
  byteLength: number
  updatedAt: number | null
}

async function readList(): Promise<v.InferOutput<typeof FontList>> {
  return (await readCacheJSON(LIST, FontList)) ?? { version: 1, entries: {} }
}

async function sha256(data: BufferSource): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Tells a face apart, and the part of it downloaded for some characters, in any order. */
function keyOf(family: string, style: string, characters = ''): Promise<string> {
  const letters = [...new Set(characters)].sort().join('')
  return sha256(new TextEncoder().encode([family, style, letters].join('\0')))
}

export async function summarizeDownloadedFonts(): Promise<DownloadedFontsSummary> {
  const fonts = Object.values((await readList()).entries)
  return {
    count: fonts.length,
    byteLength: sumBy(fonts, ({ byteLength }) => byteLength),
    updatedAt: fonts.length > 0 ? Math.max(...fonts.map(({ updatedAt }) => updatedAt)) : null
  }
}

/** Each change reads the list and writes it back, so two at once would lose one's font. */
const changeList = createTaskQueue()

export function removeDownloadedFonts(): Promise<void> {
  return changeList(() => removeCachePrefix(FOLDER))
}

/** The fonts downloaded before, for the font manager to take rather than download again. */
export const downloadedFonts: DownloadedFontCache = {
  async read(family, style, characters) {
    const key = await keyOf(family, style, characters)
    const { entries } = await readList()
    if (!Object.hasOwn(entries, key)) return null
    const { file, byteLength, sha256: expected } = entries[key]
    const data = await readCacheBytes(pathOf(file))
    // A file that a crash cut short, or that something changed, is downloaded again.
    const isWhole = data?.byteLength === byteLength && (await sha256(data)) === expected
    return isWhole ? data : null
  },

  async write(family, style, data, characters) {
    const key = await keyOf(family, style, characters)
    const file = `${key}.ttf`
    const hash = await sha256(data)
    await changeList(async () => {
      await writeCacheBytes(pathOf(file), data)
      const list = await readList()
      const { byteLength } = data
      list.entries[key] = { family, style, file, byteLength, sha256: hash, updatedAt: Date.now() }
      await writeCacheJSON(LIST, list)
    })
  }
}
