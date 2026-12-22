/** Why an entry left the cache: pushed out by a newer one, overwritten, or removed by its owner. */
export type CacheRemovalReason = 'evict' | 'replace' | 'delete' | 'clear'

export interface ResourceCacheOptions<K, V> {
  maxEntries?: number
  /** The most all entries may weigh together, in the unit `weight` returns. */
  maxWeight?: number
  /** What one entry weighs, read once when it is stored; 1 when absent. */
  weight?: (value: V, key: K) => number
  /** Frees a value the cache owned. It runs once the cache is consistent again. */
  dispose?: (value: V, key: K, reason: CacheRemovalReason) => void
}

/** One stored value, chained to the entries used just before and just after it. */
class Entry<K, V> {
  older: Entry<K, V> | null = null
  newer: Entry<K, V> | null = null

  constructor(
    readonly key: K,
    readonly value: V,
    readonly weight: number
  ) {}
}

const isCount = (value: number) => Number.isSafeInteger(value) && value >= 0
const isLimit = (value: number) => value === Infinity || isCount(value)

/**
 * Keeps the most recently used values within a budget and frees the others.
 *
 * Storing a value hands it to the cache, which disposes it when it leaves; a value `set` turned
 * down stays with the caller. What `get` returns is on loan until then. Two keys must not hold
 * the same value, as it would be disposed twice. Only `get` and `set` count as a use.
 */
export class ResourceCache<K, V> {
  readonly #entries = new Map<K, Entry<K, V>>()
  readonly #options: ResourceCacheOptions<K, V>
  readonly #maxEntries: number
  readonly #maxWeight: number
  #leastRecent: Entry<K, V> | null = null
  #mostRecent: Entry<K, V> | null = null
  #weight = 0

  constructor(options: ResourceCacheOptions<K, V>) {
    const { maxEntries = Infinity, maxWeight = Infinity } = options
    const bounded = maxEntries !== Infinity || maxWeight !== Infinity
    if (!bounded || !isLimit(maxEntries) || !isLimit(maxWeight))
      throw new RangeError('ResourceCache requires a finite non-negative count or weight budget')
    this.#options = options
    this.#maxEntries = maxEntries
    // Totals past this would no longer add up exactly.
    this.#maxWeight = Math.min(maxWeight, Number.MAX_SAFE_INTEGER)
  }

  get size(): number {
    return this.#entries.size
  }

  get weight(): number {
    return this.#weight
  }

  has(key: K): boolean {
    return this.#entries.has(key)
  }

  /** The value under a key, without counting as a use of it. */
  peek(key: K): V | undefined {
    return this.#entries.get(key)?.value
  }

  get(key: K): V | undefined {
    const entry = this.#entries.get(key)
    if (entry && entry !== this.#mostRecent) {
      this.#unchain(entry)
      this.#chain(entry)
    }
    return entry?.value
  }

  /** Stores a value and takes ownership of it. False when it could never fit. */
  set(key: K, value: V): boolean {
    const weight = this.#weigh(value, key)
    if (weight > this.#maxWeight || this.#maxEntries === 0) return false

    const replaced = this.#entries.get(key)
    if (replaced) this.#take(replaced)
    // Room is made first, so the total never passes the limit, not even for a moment.
    const evicted: Entry<K, V>[] = []
    while (this.#leastRecent && !this.#hasRoomFor(weight)) {
      evicted.push(this.#leastRecent)
      this.#take(this.#leastRecent)
    }

    const entry = new Entry(key, value, weight)
    this.#entries.set(key, entry)
    this.#weight += weight
    this.#chain(entry)

    const freed = new Map<Entry<K, V>, CacheRemovalReason>()
    if (replaced && replaced.value !== value) freed.set(replaced, 'replace')
    for (const old of evicted) freed.set(old, 'evict')
    this.#disposeAll(freed)
    return true
  }

  delete(key: K): boolean {
    const entry = this.#entries.get(key)
    if (!entry) return false
    this.#take(entry)
    this.#options.dispose?.(entry.value, key, 'delete')
    return true
  }

  clear(): void {
    const freed = new Map<Entry<K, V>, CacheRemovalReason>()
    for (const entry of this.#entries.values()) freed.set(entry, 'clear')
    this.#entries.clear()
    this.#leastRecent = null
    this.#mostRecent = null
    this.#weight = 0
    this.#disposeAll(freed)
  }

  *entries(): IterableIterator<[K, V]> {
    for (const [key, { value }] of this.#entries) yield [key, value]
  }

  *values(): IterableIterator<V> {
    for (const { value } of this.#entries.values()) yield value
  }

  [Symbol.iterator](): IterableIterator<[K, V]> {
    return this.entries()
  }

  #weigh(value: V, key: K): number {
    const weight = this.#options.weight ? this.#options.weight(value, key) : 1
    // Weightless entries never fill a weight budget, so something else has to bound them.
    const endless = weight === 0 && this.#maxEntries === Infinity
    if (endless || !isCount(weight))
      throw new RangeError(
        'ResourceCache requires safe-integer weights and a finite entry limit for zero weights'
      )
    return weight
  }

  #hasRoomFor(weight: number): boolean {
    return this.#entries.size < this.#maxEntries && weight <= this.#maxWeight - this.#weight
  }

  #take(entry: Entry<K, V>): void {
    this.#unchain(entry)
    this.#entries.delete(entry.key)
    this.#weight -= entry.weight
  }

  #chain(entry: Entry<K, V>): void {
    entry.older = this.#mostRecent
    entry.newer = null
    if (entry.older) entry.older.newer = entry
    else this.#leastRecent = entry
    this.#mostRecent = entry
  }

  #unchain({ older, newer }: Entry<K, V>): void {
    if (older) older.newer = newer
    else this.#leastRecent = newer
    if (newer) newer.older = older
    else this.#mostRecent = older
  }

  /** Every value is freed even if freeing one of them fails. */
  #disposeAll(freed: ReadonlyMap<Entry<K, V>, CacheRemovalReason>): void {
    const failures: unknown[] = []
    for (const [{ key, value }, reason] of freed) {
      try {
        this.#options.dispose?.(value, key, reason)
      } catch (error) {
        failures.push(error)
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'ResourceCache cleanup failed')
  }
}
