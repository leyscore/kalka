import { layerEffects, type MotionTrack } from '@kalka/dom-css/export'

import type { EditorStore } from '@/app/editor/active-store'
import { elementsOnCanvas } from '@/app/presence/canvas-scene'

/** Tracks being changed, shown in place of those of their layer until they are saved. */
export interface DraftTracks {
  id: string
  tracks: readonly MotionTrack[]
}

/**
 * Holds the layers of a frame on the canvas as they are at one moment. The canvas draws a design
 * at rest, so this lays stopped animations over its elements and takes them off when done; the
 * document does not change.
 */
export class MotionStage {
  private held: { element: Element; layerId: string; animation: Animation }[] = []

  constructor(private readonly store: EditorStore) {}

  /** Takes the layers' animations anew, after they changed. */
  load(layerIds: readonly string[], draft: DraftTracks | null): void {
    this.clear()
    const { graph } = this.store
    for (const id of layerIds) {
      const node = graph.getNode(id)
      if (!node) continue
      const effects = layerEffects(graph, node, draft?.id === id ? [...draft.tracks] : undefined)
      for (const { id: layerId, keyframes, options } of effects)
        for (const element of elementsOnCanvas(this.store, layerId)) {
          const animation = element.animate(keyframes, options)
          animation.pause()
          this.held.push({ element, layerId, animation })
        }
    }
  }

  show(time: number): void {
    for (const { animation } of this.held) animation.currentTime = time
  }

  /** Whether the canvas has drawn some layer again, on an element this does not hold. */
  get isStale(): boolean {
    return this.held.some(
      ({ element, layerId }) => !elementsOnCanvas(this.store, layerId).includes(element)
    )
  }

  clear(): void {
    for (const { animation } of this.held) animation.cancel()
    this.held = []
  }
}
