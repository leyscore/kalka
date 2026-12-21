import {
  compareSiblings,
  newestParent,
  rankPlacements,
  type ParentEdge,
  type ParentEntries
} from './entries'

export interface LayerTreeOptions {
  /** Where a layer that no recorded parent can take goes, or null to leave it out of the tree. */
  orphanParentOf(layerId: string): string | null
}

/** A layer whose parent changed; `from` is undefined for a layer the tree had not placed yet. */
export interface TreeMove {
  layerId: string
  from: string | null | undefined
  to: string | null
}

interface LayerRecord {
  entries: ParentEntries
  orderKey: string | undefined
  /** Where the layer sits: null for the root, undefined until `resolve` places it. */
  parent: string | null | undefined
}

/** The counter of a placement no move made: the root's, or an orphan's on its page. */
const UNMOVED = -1

/** A layer being placed: the placements it can still take, and which of them it is trying. */
interface Candidate {
  readonly placements: readonly ParentEdge[]
  readonly isRoot: boolean
  attempt: number
  parent: string | null
  counter: number
}

/**
 * The layer tree a shared document describes, resolved the same way on every peer.
 *
 * It follows Evan Wallace's mutable tree hierarchy
 * (https://madebyevan.com/algos/crdt-mutable-tree-hierarchy/). A layer sits under the parent its
 * newest entry names. Moves made at the same time can close a loop: the latest of them, by
 * counter and then by layer id, gives way to that layer's next entry, until every loop is open.
 * A layer with no parent left to take goes where `orphanParentOf` says, its page.
 *
 * Only the entries decide the outcome, never the order they arrived in, so peers with the same
 * entries have the same tree. `resolve` looks again only at layers that changed, that lost their
 * parent, or that are displaced: sitting elsewhere than their newest entry says.
 */
export class LayerTree {
  private readonly records = new Map<string, LayerRecord>()
  private readonly childSets = new Map<string, Set<string>>()
  private readonly displaced = new Set<string>()
  private readonly unresolved = new Set<string>()
  private newestCounter = 0

  constructor(private readonly options: LayerTreeOptions) {}

  has(layerId: string): boolean {
    return this.records.has(layerId)
  }

  /** The highest move counter among all entries seen so far. */
  get maxCounter(): number {
    return this.newestCounter
  }

  entriesOf(layerId: string): ParentEntries | undefined {
    return this.records.get(layerId)?.entries
  }

  orderKeyOf(layerId: string): string | undefined {
    return this.records.get(layerId)?.orderKey
  }

  /** Null for the root, undefined for a layer the tree does not hold. */
  parentOf(layerId: string): string | null | undefined {
    return this.records.get(layerId)?.parent
  }

  /** The ids of a parent's children, in the order every peer shows them. */
  childrenOf(parentId: string): string[] {
    return Array.from(
      this.childSets.get(parentId) ?? [],
      (id) => [id, this.orderKeyOf(id)] as const
    )
      .sort(compareSiblings)
      .map(([id]) => id)
  }

  isDisplaced(layerId: string): boolean {
    return this.displaced.has(layerId)
  }

  /**
   * The displaced layers from `startIds` up to the root. A move writes their current parent again
   * with its own counter; otherwise it could free the loop that keeps one of them out of its
   * newest parent, and pull it back there.
   */
  displacedAncestors(startIds: Iterable<string | null | undefined>): string[] {
    const path = new Set<string>()
    for (const start of startIds) {
      let id = start
      while (id != null && !path.has(id)) {
        path.add(id)
        id = this.parentOf(id)
      }
    }
    return [...path].filter((id) => this.displaced.has(id))
  }

  /** Takes a layer's shared entries and order key; the next `resolve` places it. */
  setLayer(layerId: string, entries: ParentEntries, orderKey: string | undefined): void {
    this.records.set(layerId, { entries, orderKey, parent: this.parentOf(layerId) })
    for (const counter of entries.values()) this.sawCounter(counter)
    this.unresolved.add(layerId)
  }

  setOrderKey(layerId: string, orderKey: string): void {
    const record = this.records.get(layerId)
    if (record) record.orderKey = orderKey
  }

  /**
   * Takes a move this peer made. Its counter is newer than any the layer has, so the layer goes
   * under `parentId` at once, with nothing to resolve.
   */
  placeLocally(layerId: string, parentId: string, counter: number): void {
    const record = this.records.get(layerId)
    this.records.set(layerId, {
      entries: new Map(record?.entries).set(parentId, counter),
      orderKey: record?.orderKey,
      parent: record?.parent
    })
    this.sawCounter(counter)
    this.settle(layerId, parentId)
  }

  /** Drops a layer; the next `resolve` finds its children another parent. */
  deleteLayer(layerId: string): void {
    const record = this.records.get(layerId)
    if (!record) return
    if (record.parent != null) this.childSets.get(record.parent)?.delete(layerId)
    for (const childId of this.childSets.get(layerId) ?? []) this.unresolved.add(childId)
    this.childSets.delete(layerId)
    this.records.delete(layerId)
    this.displaced.delete(layerId)
    this.unresolved.delete(layerId)
  }

  /** Places the layers changed since the last call, and returns those whose parent changed. */
  resolve(): TreeMove[] {
    const candidates = new Map<string, Candidate>()
    const consider = (id: string) => candidates.set(id, this.candidateFor(id))
    for (const id of this.unresolved) if (this.has(id)) consider(id)
    for (const id of this.displaced) if (!candidates.has(id)) consider(id)
    this.unresolved.clear()
    this.openLoops(candidates, consider)

    const moves: TreeMove[] = []
    for (const [layerId, { parent: to }] of candidates) {
      const from = this.parentOf(layerId)
      if (from !== to) moves.push({ layerId, from, to })
      this.settle(layerId, to)
    }
    return moves
  }

  /** A layer at its newest entry whose parent exists. */
  private candidateFor(layerId: string): Candidate {
    const entries = this.entriesOf(layerId) ?? new Map<string, number>()
    const candidate: Candidate = {
      placements: rankPlacements(entries).filter(
        ({ parentId }) => parentId !== layerId && this.has(parentId)
      ),
      isRoot: entries.size === 0,
      attempt: 0,
      parent: null,
      counter: UNMOVED
    }
    this.tryPlacement(layerId, candidate)
    return candidate
  }

  private tryPlacement(layerId: string, candidate: Candidate): void {
    const { placements, attempt, isRoot } = candidate
    const placement = placements.at(attempt)
    candidate.counter = placement?.counter ?? UNMOVED
    if (placement) candidate.parent = placement.parentId
    // Its page comes after its last entry; when even that closes a loop, it stays out of the tree.
    else if (!isRoot && attempt === placements.length) {
      candidate.parent = this.options.orphanParentOf(layerId)
    } else candidate.parent = null
  }

  /**
   * Moves the latest placement of each loop to its layer's next entry, until there is no loop.
   * Layers that are not candidates sit at their newest entry and made no loop before, so a loop
   * runs through a candidate that was just placed; a round only follows those.
   */
  private openLoops(candidates: Map<string, Candidate>, consider: (id: string) => void): void {
    const parentOf = (id: string) => {
      const candidate = candidates.get(id)
      return candidate ? candidate.parent : this.parentOf(id)
    }
    const counterOf = (id: string) => candidates.get(id)?.counter ?? UNMOVED

    let justPlaced = [...candidates.keys()]
    while (justPlaced.length > 0) {
      const loops = this.loopsFrom(justPlaced, parentOf)
      justPlaced = []
      for (const loop of loops) {
        for (const id of loop) {
          if (candidates.has(id)) continue
          consider(id)
          justPlaced.push(id)
        }
        const latest = loop.reduce((a, b) => {
          const later = counterOf(b) - counterOf(a)
          return later > 0 || (later === 0 && b > a) ? b : a
        })
        const candidate = candidates.get(latest)
        if (!candidate) continue
        candidate.attempt += 1
        this.tryPlacement(latest, candidate)
        justPlaced.push(latest)
      }
    }
  }

  /** Each loop that following parents up from `starts` runs into, once. */
  private loopsFrom(
    starts: readonly string[],
    parentOf: (id: string) => string | null | undefined
  ): string[][] {
    const loops: string[][] = []
    // The start whose walk reached each layer first: meeting one's own trail closes a loop.
    const reachedFrom = new Map<string, string>()
    for (const start of starts) {
      const trail: string[] = []
      let id: string | null | undefined = start
      while (id != null && this.has(id) && !reachedFrom.has(id)) {
        reachedFrom.set(id, start)
        trail.push(id)
        id = parentOf(id)
      }
      if (id != null && trail.length > 0 && reachedFrom.get(id) === start) {
        loops.push(trail.slice(trail.indexOf(id)))
      }
    }
    return loops
  }

  /** Puts a layer under a parent, and notes whether its newest entry says elsewhere. */
  private settle(layerId: string, parentId: string | null): void {
    const record = this.records.get(layerId)
    if (!record) return
    if (record.parent !== parentId) {
      if (record.parent != null) this.childSets.get(record.parent)?.delete(layerId)
      record.parent = parentId
    }
    if (parentId !== null) {
      const siblings = this.childSets.get(parentId)
      if (siblings) siblings.add(layerId)
      else this.childSets.set(parentId, new Set([layerId]))
    }
    if ((newestParent(record.entries) ?? null) === parentId) this.displaced.delete(layerId)
    else this.displaced.add(layerId)
  }

  private sawCounter(counter: number): void {
    this.newestCounter = Math.max(this.newestCounter, counter)
  }
}
