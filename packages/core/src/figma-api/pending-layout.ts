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
    // Layout's own writes are its result, not new edits.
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
 * Records the graph's edits so that reading geometry lays out what they touched first, as Figma
 * does: a script that fills a child and then reads its width sees the filled width. Every API over
 * a graph shares its recorder: a script that failed before its tool laid out its edits leaves them
 * for the next read to lay out.
 */
export function startPendingLayout(scene: SceneGraph): void {
  const recorder = recorders.get(scene) ?? new PendingLayout(scene)
  recorders.set(scene, recorder)
}

/** Lays out the edits recorded since the last geometry read. */
export const flushPendingLayout = (scene: SceneGraph): void => recorders.get(scene)?.flush()
