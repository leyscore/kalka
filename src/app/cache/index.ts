import * as v from 'valibot'

import { isTauri } from '@/app/tauri/env'

/** Changing it leaves behind everything cached so far. */
const VERSION = 'v1'

/** Where cached things are kept, by names whose `/` make folders. */
interface CacheStore {
  /** The entry, or null when there is none to read. */
  read(key: string): Promise<Uint8Array | string | null>
  write(key: string, content: Uint8Array | string): Promise<void>
  /** Everything whose name starts with `key`. */
  clear(key: string): Promise<void>
}

/** Files in the app's own folder, which a page in the desktop app reads through its main process. */
const files: CacheStore = (() => {
  const load = async () => {
    const fs = await import('@tauri-apps/plugin-fs')
    return { fs, options: { baseDir: fs.BaseDirectory.AppLocalData } }
  }
  const pathOf = (...names: string[]) =>
    ['cache', VERSION, ...names.map(encodeURIComponent)].join('/')
  return {
    async read(key) {
      const { fs, options } = await load()
      try {
        return await fs.readFile(pathOf(...key.split('/')), options)
      } catch {
        // Nothing kept yet, or a file that cannot be read: both are fetched again.
        return null
      }
    },
    async write(key, content) {
      const { fs, options } = await load()
      const names = key.split('/')
      await fs.mkdir(pathOf(...names.slice(0, -1)), { ...options, recursive: true })
      const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
      await fs.writeFile(pathOf(...names), bytes, options)
    },
    async clear(key) {
      const { fs, options } = await load()
      try {
        await fs.remove(pathOf(...key.split('/')), { ...options, recursive: true })
      } catch (error) {
        console.warn(`Could not clear the cache of "${key}":`, error)
      }
    }
  }
})()

/** A browser's local storage. It is small and holds only text, so bytes are not kept there. */
const webStorage: CacheStore = (() => {
  const prefix = `kalka:cache:${VERSION}:`
  // Tests and scripts run without a window.
  const storage = (): Storage | undefined =>
    'window' in globalThis ? window.localStorage : undefined
  return {
    read: async (key) => storage()?.getItem(prefix + key) ?? null,
    async write(key, content) {
      if (typeof content === 'string') storage()?.setItem(prefix + key, content)
    },
    async clear(key) {
      const kept = storage()
      if (!kept) return
      const names = Array.from({ length: kept.length }, (_, index) => kept.key(index))
      for (const name of names) if (name?.startsWith(prefix + key)) kept.removeItem(name)
    }
  }
})()

const store = () => (isTauri() ? files : webStorage)

export async function readCacheText(key: string): Promise<string | null> {
  const content = await store().read(key)
  return content instanceof Uint8Array ? new TextDecoder().decode(content) : content
}

export function writeCacheText(key: string, value: string): Promise<void> {
  return store().write(key, value)
}

/** Bytes written by `writeCacheBytes`; never any in a browser, which keeps none. */
export async function readCacheBytes(key: string): Promise<ArrayBuffer | null> {
  const content = await store().read(key)
  // A copy, because a file's bytes can be a view into a larger buffer.
  return content instanceof Uint8Array ? new Uint8Array(content).buffer : null
}

export function writeCacheBytes(key: string, value: ArrayBuffer): Promise<void> {
  return store().write(key, new Uint8Array(value))
}

export function removeCachePrefix(prefix: string): Promise<void> {
  return store().clear(prefix)
}

/** What wraps a JSON value: when it was written, for readers that want a recent one. */
const EnvelopeSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ updatedAt: v.number(), value: v.unknown() })
)

export function writeCacheJSON(key: string, value: unknown): Promise<void> {
  return writeCacheText(key, JSON.stringify({ updatedAt: Date.now(), value }))
}

/**
 * A value `writeCacheJSON` kept, if it is at most `maxAgeMs` old and still of the shape asked
 * for; otherwise null, so that it is fetched again.
 */
export async function readCacheJSON<Schema extends v.GenericSchema>(
  key: string,
  schema: Schema,
  maxAgeMs = Infinity
): Promise<v.InferOutput<Schema> | null> {
  const entry = v.safeParse(EnvelopeSchema, await readCacheText(key))
  if (!entry.success || Date.now() - entry.output.updatedAt > maxAgeMs) return null
  const { success, output } = v.safeParse(schema, entry.output.value)
  return success ? output : null
}
