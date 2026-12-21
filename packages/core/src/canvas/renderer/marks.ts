import {
  AI_DONE_DURATION_MS,
  FLASH_ATTACK_MS,
  FLASH_HOLD_MS,
  FLASH_RELEASE_MS
} from '#core/constants'

/** Lights a layer up for a moment, from now on the page's clock. */
const flash = (nodeId: string) => ({ nodeId, startTime: performance.now() })

type Flash = ReturnType<typeof flash>

const FLASH_MS = FLASH_ATTACK_MS + FLASH_HOLD_MS + FLASH_RELEASE_MS

/** The marks on layers an agent touches, which the overlay over the canvas reads and animates. */
export class LayerMarks {
  _flashes: Flash[] = []
  _aiActiveNodes = new Set<string>()
  _aiDoneFlashes: Flash[] = []

  flashNode(nodeId: string): void {
    this._flashes.push(flash(nodeId))
  }

  aiMarkActive(nodeIds: string[]): void {
    for (const id of nodeIds) this._aiActiveNodes.add(id)
  }

  /** Ends the work on layers, with a flash on those that were marked as worked on. */
  aiMarkDone(nodeIds: string[]): void {
    this.aiFlashDone(nodeIds.filter((id) => this._aiActiveNodes.delete(id)))
  }

  aiFlashDone(nodeIds: string[]): void {
    const startTime = performance.now()
    for (const nodeId of nodeIds) this._aiDoneFlashes.push({ nodeId, startTime })
  }

  aiClearAll(): void {
    this._aiActiveNodes.clear()
    this._aiDoneFlashes = []
  }

  /** Whether anything still moves. Flashes that ran their course are dropped on the way. */
  get hasActiveFlashes(): boolean {
    const now = performance.now()
    const running = (flashes: Flash[], length: number) =>
      flashes.some(({ startTime }) => now - startTime > length)
        ? flashes.filter(({ startTime }) => now - startTime <= length)
        : flashes
    this._flashes = running(this._flashes, FLASH_MS)
    this._aiDoneFlashes = running(this._aiDoneFlashes, AI_DONE_DURATION_MS)
    return this._flashes.length + this._aiDoneFlashes.length + this._aiActiveNodes.size > 0
  }
}
