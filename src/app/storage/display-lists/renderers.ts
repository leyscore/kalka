import type { DisplayListRenderer } from '@kalka/core/display-list'
import type { SceneGraph } from '@kalka/scene-graph'

/** After a minute away from the canvas, release the worker, including its entire WASM heap. */
export const RENDERER_IDLE_MS = 60_000
type Version = SceneGraph['interVersion']

interface Entry<T> {
  drawer: T
  active: number
  timeout?: ReturnType<typeof setTimeout>
}

/**
 * Each Inter version needs its own font registry. A draw owns its renderer from the start
 * of image lookup through the bitmap reply, including while another overlapping draw ends.
 */
export function createDisplayRenderers<
  T extends Pick<DisplayListRenderer, 'destroy' | 'trimImages'>
>(create: () => T) {
  const entries = new Map<Version, Entry<T>>()
  return async function withRenderer<Result>(
    version: Version,
    draw: (renderer: T) => Promise<Result>
  ): Promise<Result> {
    let entry = entries.get(version)
    if (!entry) {
      entry = { drawer: create(), active: 0 }
      entries.set(version, entry)
    }
    clearTimeout(entry.timeout)
    entry.active++
    try {
      return await draw(entry.drawer)
    } finally {
      if (--entry.active === 0) {
        const idle = entry
        idle.timeout = setTimeout(() => {
          entries.delete(version)
          idle.drawer.destroy()
        }, RENDERER_IDLE_MS)
        idle.drawer.trimImages()
      }
    }
  }
}

/** Share only concurrent reads. A data URL can retain megabytes after its digest is stored. */
export function shareImageWrites(save: (source: string) => Promise<string | null>) {
  const pending = new Map<string, Promise<string | null>>()
  return (source: string) => {
    const current = pending.get(source)
    if (current) return current
    const write = save(source).finally(() => pending.delete(source))
    pending.set(source, write)
    return write
  }
}
