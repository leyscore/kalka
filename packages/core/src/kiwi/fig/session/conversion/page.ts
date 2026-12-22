import type { FigLayers } from '@kalka/engine'
import type { PlainLayerGroup, PlainLayerSource } from '@kalka/fig'

import { createLayerConverter } from '#core/kiwi/fig/session/conversion/client'

/** About how many layers a worker converts at a time: a few tenths of a second of work. */
export const CONVERSION_GROUP_LAYERS = 4000
/** A page with fewer groups is converted by the time workers have started. */
const FEWEST_GROUPS = 3

export interface ConvertedGroup {
  group: PlainLayerGroup
  layers: FigLayers
}

/** The plain layers of a page, being converted by workers. */
export interface PageConversion {
  /** The top-level layers a worker has yet to convert, or that were not taken yet. */
  readonly waiting: ReadonlySet<string>
  /**
   * Resolves once a group can be taken, or with `all` once every one can. `onProgress` is called
   * as they come. A group no worker could convert no longer waits: it is loaded another way.
   */
  ready(all: boolean, onProgress?: () => void): Promise<void>
  /** Takes converted groups, in the page's order, until they hold `limit` layers. */
  take(limit: number): ConvertedGroup[]
  dispose(): void
}

/** Shares a page's groups out among at most `workers` workers; undefined where that is no faster or not possible. */
export function startPageConversion(
  {
    graphPageId,
    groups,
    source
  }: {
    graphPageId: string
    groups: readonly PlainLayerGroup[]
    source: PlainLayerSource
  },
  workers: number,
  createConverter: typeof createLayerConverter = createLayerConverter
): PageConversion | undefined {
  if (groups.length < FEWEST_GROUPS) return undefined
  const converter = createConverter(source, Math.min(workers, groups.length))
  if (!converter) return undefined
  const waiting = new Set(groups.flatMap(({ roots }) => [...roots.values()]))
  const converted = new Map<PlainLayerGroup, FigLayers>()
  const forget = ({ roots }: PlainLayerGroup) => {
    for (const id of roots.values()) waiting.delete(id)
  }
  const convert = async (group: PlainLayerGroup): Promise<void> => {
    try {
      converted.set(group, await converter.convert(graphPageId, group))
    } catch {
      forget(group)
    }
  }
  /** The groups workers are still at, each until it can be taken or was given up. */
  const pending = new Set<Promise<void>>()
  for (const group of groups) {
    const conversion = convert(group).finally(() => {
      pending.delete(conversion)
      if (pending.size === 0) converter.dispose()
    })
    pending.add(conversion)
  }
  const next = () => Promise.race(pending)
  return {
    waiting,
    async ready(all, onProgress) {
      if (!all) {
        // One that was given up leaves nothing to take.
        while (pending.size > 0 && converted.size === 0) await next()
        return
      }
      while (pending.size > 0) {
        await next()
        onProgress?.()
      }
    },
    take(limit) {
      const taken: ConvertedGroup[] = []
      let count = 0
      for (const group of groups) {
        const layers = converted.get(group)
        if (!layers) continue
        if (count >= limit) break
        count += group.ids.length
        converted.delete(group)
        forget(group)
        taken.push({ group, layers })
      }
      return taken
    },
    dispose: () => converter.dispose()
  }
}
