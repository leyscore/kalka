import type { SceneGraph } from '@kalka/scene-graph'

import { whenIdle } from '@/app/runtime/idle'
import { appPreferences } from '@/app/settings/preferences/store'

/** Read when a document opens: one that is open keeps its layers the way it has them. */
const packsLayers = () => appPreferences.value.rendering.compactLayers

/** Documents with fewer layers gain too little memory to be worth it. */
const FEWEST_NODES = 2_000
/** How long a layer is left alone before it is packed. */
const ROUND_MS = 5_000
/** Layers packed in one idle period: about 5 ms of work. */
const STEP = 100
/**
 * How long a page that is never idle may put a step off. The thumbnails of a large page keep it
 * busy for minutes and lay out some two hundred layers a second, which are objects until packed:
 * steps two seconds apart fell behind, and the page ended up holding most layers as objects.
 */
const IDLE_TIMEOUT_MS = 200

/**
 * Has a document whose layers are still to come in from its file take them straight into the
 * engine's memory, where most of a large page stays until it is looked at.
 */
export function packLoadedNodes(graph: SceneGraph): void {
  if (packsLayers()) graph.enableNodePacking()
}

/** The main thread and the worker that reads the file keep a core each busy. */
const BUSY_CORES = 2
const MOST_CONVERSION_WORKERS = 4

/** How many more workers may convert the layers a document takes that way, while it opens. */
export function layerConversionWorkers(): number {
  if (!packsLayers()) return 0
  return Math.min(MOST_CONVERSION_WORKERS, Math.max(0, navigator.hardwareConcurrency - BUSY_CORES))
}

/** Packs the idle layers of whichever graph `currentGraph` gives, until the result is called. */
export function startPackingIdleNodes(currentGraph: () => SceneGraph): () => void {
  let cancel: () => void = () => undefined
  if (!packsLayers()) return cancel
  const wait = () => {
    const timer = setTimeout(() => {
      if (isWorthPacking(currentGraph())) schedule()
      else wait()
    }, ROUND_MS)
    cancel = () => clearTimeout(timer)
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

const isWorthPacking = (graph: SceneGraph) =>
  graph.packsIdleNodes || graph.nodeCount >= FEWEST_NODES

function step(graph: SceneGraph): boolean {
  if (isWorthPacking(graph)) graph.enableNodePacking()
  return graph.packIdleNodes(STEP)
}
