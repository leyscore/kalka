export interface UndoEntry {
  label: string
  forward: () => void
  inverse: () => void
  /** Entries recorded one after the other with the same key count as one step. */
  coalesceKey?: string
}

export interface UndoManagerOptions {
  /** How many steps to keep. All of them for zero, a negative number or `Infinity`. */
  limit?: number
  /** Called whenever what Undo or Redo would do has changed. */
  onChange?: () => void
  /** Completes an entry as it is recorded, such as with what the edit changed beside it. */
  onRecord?: (entry: UndoEntry) => UndoEntry
}

/** Which way a step is played: `inverse` to undo it, `forward` to do it again. */
type Direction = 'inverse' | 'forward'

/** What the edits of one step are recorded in until it is over. */
interface UndoBatch extends Pick<UndoEntry, 'label' | 'coalesceKey'> {
  entries: UndoEntry[]
}

/** How many edits undo keeps by default. */
export const DEFAULT_HISTORY_LIMIT = 200

function play(steps: readonly UndoEntry[], direction: Direction): void {
  const ordered = direction === 'inverse' ? steps.toReversed() : steps
  for (const step of ordered) step[direction]()
}

/** One step that does what several did. */
function joined(steps: readonly UndoEntry[], label: string, coalesceKey?: string): UndoEntry {
  return {
    label,
    forward: () => play(steps, 'forward'),
    inverse: () => play(steps, 'inverse'),
    coalesceKey
  }
}

/**
 * Notes the steps a person makes while something else runs, such as an agent's call. They have to
 * account for all that the person changed, so it gives up once history moves in any other way.
 */
class StepFollower {
  private steps: UndoEntry[] | null = []

  add(step: UndoEntry): void {
    this.steps?.push(step)
  }

  replace(step: UndoEntry, by: UndoEntry): void {
    const index = this.steps?.indexOf(step) ?? -1
    if (this.steps && index !== -1) this.steps[index] = by
    else this.giveUp()
  }

  giveUp(): void {
    this.steps = null
  }

  get result(): UndoEntry[] | null {
    return this.steps
  }
}

export class UndoManager {
  /** Steps that Undo can take back, the next one last. */
  private readonly done: UndoEntry[] = []
  /** Steps that Redo can bring back, the next one last. */
  private readonly undone: UndoEntry[] = []
  /** Steps still being made, each inside the one before it. */
  private batches: UndoBatch[] = []
  private replays = 0
  private readonly settlers = new Set<() => void>()
  private readonly followers = new Set<StepFollower>()

  constructor(private readonly options: UndoManagerOptions = {}) {}

  /** Makes an edit and records it. */
  execute(entry: UndoEntry): void {
    entry.forward()
    this.record(entry)
  }

  /** The same as `execute`. */
  apply(entry: UndoEntry): void {
    this.execute(entry)
  }

  /** Records an edit that is made already: a step of its own, or a part of the open batch. */
  record(entry: UndoEntry): void {
    this.add(this.complete(entry))
  }

  /** The same as `record`. */
  push(entry: UndoEntry): void {
    this.record(entry)
  }

  /**
   * Records an edit that isn't the person's, such as an agent's while a colour picker is open: a
   * step of its own even inside a batch, after what the batch holds so far, which settles first.
   */
  pushStep(entry: UndoEntry): void {
    this.settle()
    this.addStep(this.complete(entry), false)
  }

  /**
   * Notes the steps the person makes from now on; those of `pushStep` are not theirs. `stop`
   * returns them in order, or null when they don't tell all that the person did, because they
   * undid or redid something, or went on with an earlier step.
   */
  followSteps(): { stop: () => UndoEntry[] | null } {
    const follower = new StepFollower()
    this.followers.add(follower)
    return {
      stop: () => {
        this.followers.delete(follower)
        return follower.result
      }
    }
  }

  /** Plays steps, given in the order they were made, without a trace in the history. */
  replaySteps(steps: readonly UndoEntry[], direction: Direction): void {
    // Nested replays count, since undoing a step can undo another.
    this.replays++
    try {
      play(steps, direction)
    } finally {
      this.replays--
    }
  }

  /** Whether a step is being undone or redone now, rather than made. */
  get isReplaying(): boolean {
    return this.replays > 0
  }

  /**
   * Has `settle` called before Undo and Redo, to record an edit that is still held back, such as
   * the drags in a colour picker, so that they act on it. Returns what removes it.
   */
  onBeforeHistory(settle: () => void): () => void {
    this.settlers.add(settle)
    return () => this.settlers.delete(settle)
  }

  /** Takes back the last step and returns its label, or null when there is none. */
  undo(): string | null {
    return this.travel(this.done, 'inverse', this.undone)
  }

  /** Brings back the step undone last and returns its label, or null when there is none. */
  redo(): string | null {
    return this.travel(this.undone, 'forward', this.done)
  }

  /** Opens a batch: what is recorded until it is committed becomes one step. */
  beginBatch(label: string, coalesceKey?: string): void {
    this.batches.push({ label, entries: [], coalesceKey })
  }

  /** Closes the batch and records it, unless it is empty. */
  commitBatch(): void {
    const batch = this.batches.pop()
    if (batch?.entries.length) this.add(joined(batch.entries, batch.label, batch.coalesceKey))
  }

  /** Closes the batch and takes back what it did. */
  rollbackBatch(): void {
    play(this.batches.pop()?.entries ?? [], 'inverse')
  }

  /** Runs `edit` as one batch, taken back if it throws. */
  runBatch<T>(label: string, edit: () => T, coalesceKey?: string): T {
    this.beginBatch(label, coalesceKey)
    try {
      const result = edit()
      this.commitBatch()
      return result
    } catch (error) {
      this.rollbackBatch()
      throw error
    }
  }

  /** Forgets the open batches and leaves what they did in place. */
  discardBatches(): void {
    this.batches = []
  }

  get isBatching(): boolean {
    return this.batches.length > 0
  }

  /** Forgets everything, as when another document opens. */
  clear(): void {
    this.done.length = 0
    this.undone.length = 0
    this.discardBatches()
    this.changed()
  }

  /** Whether Undo would do something, which includes what `onBeforeHistory` hooks would record. */
  get canUndo(): boolean {
    const isPending = this.settlers.size > 0 && this.batches.some(({ entries }) => entries.length)
    return isPending || this.done.length > 0
  }

  get canRedo(): boolean {
    return this.undone.length > 0
  }

  get undoLabel(): string | null {
    return this.peekUndo()?.label ?? null
  }

  get redoLabel(): string | null {
    return this.peekRedo()?.label ?? null
  }

  /** The step Undo would take back after `depth` others, to tell whether it is still there. */
  peekUndo(depth = 0): UndoEntry | undefined {
    return this.done.at(-1 - depth)
  }

  /** The step Redo would bring back after `depth` others. */
  peekRedo(depth = 0): UndoEntry | undefined {
    return this.undone.at(-1 - depth)
  }

  /** Whether a step is in place or undone, or null once the history no longer has it. */
  stateOf(entry: UndoEntry): 'applied' | 'undone' | null {
    if (this.done.includes(entry)) return 'applied'
    return this.undone.includes(entry) ? 'undone' : null
  }

  /**
   * Makes the last two steps one, such as a text layer's creation and the first words typed in
   * it. It takes the first one's label unless given another.
   */
  mergeWithPrevious(label?: string): void {
    if (this.done.length < 2) return
    const steps = this.done.splice(-2)
    this.done.push(joined(steps, label ?? steps[0].label))
    this.changed()
  }

  /**
   * Takes back the last step for good, so that Redo doesn't offer it, such as a text layer that
   * was left empty. Returns false, and does nothing, when `entry` is not the last step.
   */
  withdraw(entry: UndoEntry): boolean {
    if (this.peekUndo() !== entry) return false
    this.done.pop()
    this.replaySteps([entry], 'inverse')
    this.changed()
    return true
  }

  private complete(entry: UndoEntry): UndoEntry {
    return this.options.onRecord?.(entry) ?? entry
  }

  private add(entry: UndoEntry): void {
    const batch = this.batches.at(-1)
    if (batch) batch.entries.push(entry)
    else this.addStep(entry)
  }

  private addStep(entry: UndoEntry, isFollowed = true): void {
    const last = this.peekUndo()
    if (last && entry.coalesceKey && last.coalesceKey === entry.coalesceKey) {
      // Together they go from before the first to after the last.
      const both = { ...entry, inverse: last.inverse }
      this.done[this.done.length - 1] = both
      for (const follower of this.followers) follower.replace(last, both)
    } else {
      this.done.push(entry)
      if (isFollowed) for (const follower of this.followers) follower.add(entry)
    }
    this.undone.length = 0
    const { limit = DEFAULT_HISTORY_LIMIT } = this.options
    if (limit > 0 && this.done.length > limit) this.done.splice(0, this.done.length - limit)
    this.options.onChange?.()
  }

  private settle(): void {
    for (const settle of this.settlers) settle()
  }

  private travel(from: UndoEntry[], direction: Direction, to: UndoEntry[]): string | null {
    this.settle()
    const step = from.pop()
    if (!step) return null
    this.replaySteps([step], direction)
    to.push(step)
    this.changed()
    return step.label
  }

  /** History moved in another way than by a new step. */
  private changed(): void {
    for (const follower of this.followers) follower.giveUp()
    this.options.onChange?.()
  }
}
