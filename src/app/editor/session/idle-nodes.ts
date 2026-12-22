import { useLocalStorage } from '@vueuse/core'

import type { SceneGraph } from '@kalka/scene-graph'

import { whenIdle } from '@/app/runtime/idle'

/**
 * Keeps the layers of large documents that no one edits in the engine's memory instead of as
 * objects, in editors opened after it is turned on. Off until reading a whole document no
 * longer makes every layer's object again.
 */
const packIdleNodes = useLocalStorage('kalka:pack-idle-nodes', false)

/** Documents with fewer layers gain too little memory to be worth it. */
const FEWEST_NODES = 2_000
/** How long a layer is left alone before it is packed. */
const ROUND_MS = 5_000
/** Layers packed in one idle period: about 5 ms of work. */
const STEP = 100
/** How long a page that is never idle may put a step off. */
const IDLE_TIMEOUT_MS = 2_000

/**
 * Has a document whose layers are still to come in from its file take them straight into the
 * engine's memory, where most of a large page stays until it is looked at.
 */
export function packLoadedNodes(graph: SceneGraph): void {
  if (packIdleNodes.value) graph.enableNodePacking()
}

/** Packs the idle layers of whichever graph `currentGraph` gives, until the result is called. */
export function startPackingIdleNodes(currentGraph: () => SceneGraph): () => void {
  let cancel: () => void = () => undefined
  if (!packIdleNodes.value) return cancel
  const wait = () => {
    const timer = window.setTimeout(schedule, ROUND_MS)
    cancel = () => window.clearTimeout(timer)
  }
  const schedule = () => {
    cancel = whenIdle(() => {
      if (step(currentGraph())) schedule()
      else wait()
    }, IDLE_TIMEOUT_MS)
  }
  wait()
  return () => cancel()
}

function step(graph: SceneGraph): boolean {
  if (!graph.packsIdleNodes && graph.nodeCount >= FEWEST_NODES) graph.enableNodePacking()
  return graph.packIdleNodes(STEP)
}
