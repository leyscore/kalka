import { prepareGraphTransfer } from '@kalka/scene-graph'

import { stage, type Sketch, type Stage } from '../helpers/stage'

const image = (byte: number) => new Uint8Array([byte])

/** Two documents, with an image in both and another in the first, and a copy between them. */
export function copying(...sketches: Sketch[]) {
  const [from, to] = [stage(...sketches), stage()]
  from.graph.images.set('both', image(1)).set('new', image(2))
  to.graph.images.set('both', image(1))
  return { from, to, plan: (name: string) => planOf(from, to, name) }
}

export const planOf = (from: Stage, to: Stage, name: string, dependencyPageIds: string[] = []) =>
  prepareGraphTransfer({
    source: from.graph,
    target: to.graph,
    rootIds: [from.id(name)],
    dependencyPageIds,
    parentId: to.page
  })
