import type {
  FontResolutionDemand,
  FontResolutionEvent,
  FontResolutionListener,
  FontResolutionLoader,
  FontResolutionSettled,
  FontResolutionSnapshot
} from './types'

/** A demand made at least once, and how far it got. */
interface Resolution {
  snapshot: FontResolutionSnapshot
  answer: Promise<FontResolutionSnapshot>
  /** Who to tell when it settles, each with the layers they asked for. */
  waiting: Map<FontResolutionSettled, Set<string>>
}

const idle = (key: string): FontResolutionSnapshot => ({ key, state: 'idle' })

/** Gets each font text needs once, however many layers need it, and remembers how it went. */
export class FontResolver {
  readonly #resolutions = new Map<string, Resolution>()
  readonly #listeners = new Set<FontResolutionListener>()

  constructor(private readonly load: FontResolutionLoader) {}

  /** Calls `listener` as demands move on, until the returned function is called. */
  subscribe(listener: FontResolutionListener): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  state({ key }: Pick<FontResolutionDemand, 'key'>): FontResolutionSnapshot {
    return this.#resolutions.get(key)?.snapshot ?? idle(key)
  }

  /**
   * Gets a font, or how it went when it was asked for before. `onSettled` is told only of a
   * demand still under way, with every layer that asked with it.
   */
  demand(
    demand: FontResolutionDemand,
    onSettled?: FontResolutionSettled,
    nodeId?: string
  ): Promise<FontResolutionSnapshot> {
    const known = this.#resolutions.get(demand.key)
    const resolution = known ?? this.#start(demand)
    if (onSettled && resolution.snapshot.state === 'loading') {
      const nodeIds = resolution.waiting.get(onSettled) ?? new Set()
      resolution.waiting.set(onSettled, nodeId ? nodeIds.add(nodeId) : nodeIds)
    }
    if (!known) {
      this.#notify('started', resolution.snapshot)
      resolution.answer = this.#tryCandidates(demand, resolution)
    }
    return resolution.answer
  }

  #start({ key }: FontResolutionDemand): Resolution {
    const snapshot: FontResolutionSnapshot = { key, state: 'loading' }
    const resolution = { snapshot, answer: Promise.resolve(snapshot), waiting: new Map() }
    this.#resolutions.set(key, resolution)
    return resolution
  }

  /** Gives up on a demand that is not under way, such as a font that loaded without helping. */
  exhaust({ key }: Pick<FontResolutionDemand, 'key'>): void {
    if (this.#resolutions.get(key)?.snapshot.state === 'loading') return
    const snapshot: FontResolutionSnapshot = { key, state: 'exhausted' }
    this.#resolutions.set(key, {
      snapshot,
      answer: Promise.resolve(snapshot),
      waiting: new Map()
    })
  }

  /** Forgets one demand, or all of them, so the next one tries again. */
  reset(demand?: Pick<FontResolutionDemand, 'key'>): void {
    if (demand) this.#resolutions.delete(demand.key)
    else this.#resolutions.clear()
    this.#notify('reset', idle(demand?.key ?? '*'))
  }

  async #tryCandidates(
    demand: FontResolutionDemand,
    resolution: Resolution
  ): Promise<FontResolutionSnapshot> {
    const { key, candidates } = demand
    // A demand reset meanwhile is no longer this one's to answer.
    const current = () => this.#resolutions.get(key) === resolution
    let settled: FontResolutionSnapshot | null = null
    for (const candidate of candidates) {
      if (!current()) return idle(key)
      resolution.snapshot = { key, state: 'loading', candidate }
      try {
        if (await this.load(candidate, demand)) settled = { key, state: 'loaded', candidate }
      } catch (error) {
        settled = { key, state: 'failed', candidate, error }
      }
      if (settled) break
      this.#notify('progressed', resolution.snapshot)
    }
    if (!current()) return idle(key)
    return this.#settle(resolution, settled ?? { key, state: 'exhausted' })
  }

  #settle(resolution: Resolution, snapshot: FontResolutionSnapshot): FontResolutionSnapshot {
    const { waiting } = resolution
    resolution.snapshot = snapshot
    resolution.waiting = new Map()
    this.#notify('settled', snapshot)
    for (const [onSettled, nodeIds] of waiting) {
      try {
        onSettled(snapshot, [...nodeIds])
      } catch (error) {
        console.error('A layer waiting for a font could not be updated:', error)
      }
    }
    return snapshot
  }

  #notify(event: FontResolutionEvent, snapshot: FontResolutionSnapshot): void {
    for (const listener of this.#listeners) listener(event, snapshot)
  }
}
