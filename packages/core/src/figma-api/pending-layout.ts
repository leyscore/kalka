import {
  createSceneMutationImpact,
  recordSceneMutations,
  type SceneGraph
} from '@kalka/scene-graph'

import { createLayoutRunner } from '#core/layout/mutations'

/** The edits of one document that are not laid out yet. */
class PendingLayout {
  private readonly edits = createSceneMutationImpact()
  private running = false

  constructor(private readonly scene: SceneGraph) {
    // What layout writes must not ask for another layout.
    recordSceneMutations(scene, this.edits, () => !this.running && !scene.isApplyingLayout)
  }

  flush(): void {
    if (this.running || this.edits.changedNodeIds.size === 0) return
    this.running = true
    try {
      // The recorder writes nothing meanwhile, so the edits are still whole if layout fails and
      // the next read tries again.
      createLayoutRunner(() => this.scene).runLayoutForImpact(structuredClone(this.edits))
      for (const ids of Object.values(this.edits)) ids.clear()
    } finally {
      this.running = false
    }
  }
}

/** One recorder a graph, for its lifetime. */
const recorders = new WeakMap<SceneGraph, PendingLayout>()

/**
 * Lets scripts read true sizes in the middle of their edits: from here on, edits are noted, and the
 * first read of a position or a size lays them out. A document has one recorder for all its
 * scripts, so edits that a failed script left behind are not lost.
 */
export function startPendingLayout(scene: SceneGraph): void {
  const recorder = recorders.get(scene) ?? new PendingLayout(scene)
  recorders.set(scene, recorder)
}

/** Brings positions and sizes up to date; free when nothing changed. */
export const flushPendingLayout = (scene: SceneGraph): void => recorders.get(scene)?.flush()
