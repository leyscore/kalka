import type { SceneGraph } from '@kalka/scene-graph'

export const firstPageId = (graph: SceneGraph): string => graph.getPages()[0].id
