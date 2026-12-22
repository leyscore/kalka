import type { FigLayers } from '@kalka/engine'
import type { PlainLayerGroup, PlainLayerSource } from '@kalka/fig'

import { createLayerConverter, type LayerConverter } from '#core/kiwi/fig/session/conversion/client'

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

/** Shares a page's groups out among workers; undefined where that is no faster or not possible. */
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
  createConverter: (
    source: PlainLayerSource,
    most: number
  ) => LayerConverter | undefined = createLayerConverter
): PageConversion | undefined {
  if (groups.length < FEWEST_GROUPS) return undefined
  const converter = createConverter(source, groups.length)
  if (!converter) return undefined
  const waiting = new Set(groups.flatMap(({ roots }) => [...roots.values()]))
  const converted = new Map<PlainLayerGroup, FigLayers>()
  let unfinished = groups.length
  /** Resolves the wait for the next group, while something waits. */
  let arrive: (() => void) | undefined
  const forget = ({ roots }: PlainLayerGroup) => {
    for (const id of roots.values()) waiting.delete(id)
  }
  const finish = () => {
    unfinished--
    if (unfinished === 0) converter.dispose()
    arrive?.()
  }
  for (const group of groups)
    converter.convert(graphPageId, group).then(
      (layers) => {
        converted.set(group, layers)
        finish()
      },
      () => {
        forget(group)
        finish()
      }
    )
  return {
    waiting,
    async ready(all, onProgress) {
      while (unfinished > 0 && (all || converted.size === 0)) {
        await new Promise<void>((resolve) => {
          arrive = resolve
        })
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
