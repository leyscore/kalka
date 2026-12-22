import { claimName } from '#dom-css/names'

import type { SceneGraph } from '@kalka/scene-graph'

import { componentModel } from '../components/model'
import type { ComponentModel } from '../components/types'
import type { GeneratedComponents } from '../components/uses'
import type { VectorElementRenderer } from '../projection'
import type { StoryEntry } from './entries'

/**
 * Reads the entries that become components in code, by the id of what each is made from. It goes
 * over them twice: what an instance can tell the component it is of is known only once that one
 * has been read, and from then on instances use it in place of its layers.
 */
export function generatedComponents(
  graph: SceneGraph,
  entries: readonly StoryEntry[],
  vectorElement: VectorElementRenderer | undefined
): GeneratedComponents {
  // Each is imported from the file it is named after. The items of a group have one as well.
  const fileKey = { key: (name: string) => name.toLowerCase() }
  const files = new Set(entries.map(({ file }) => fileKey.key(file)))
  const wanted = entries.flatMap(({ group: { owner }, file, generate }) => {
    const itemName = claimName(`${file}Item`, files, fileKey)
    return owner && generate ? [{ owner, name: file, itemName }] : []
  })
  const read = (generated?: GeneratedComponents) => {
    const components = new Map<string, ComponentModel>()
    for (const { owner, ...names } of wanted) {
      const model = componentModel(graph, owner, { ...names, vectorElement, generated })
      if (model) components.set(owner.id, model)
    }
    return components
  }
  return read(read())
}
