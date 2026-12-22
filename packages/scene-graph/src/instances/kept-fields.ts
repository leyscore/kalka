import type { SceneGraph, SceneNode } from '../'
import { instancesAround } from '../tree'

const BINDING = 'boundVariables/'

/** What the instances around a layer change on it, for each of them. */
export function changedFromOutside(graph: SceneGraph, node: SceneNode): Iterable<string>[] {
  return instancesAround(graph, node).map(
    ({ instanceOverrides }) => instanceOverrides.descendants.get(node.id)?.keys() ?? []
  )
}

/** The fields of a copy that its instances changed, which the component no longer sets. */
export class KeptFields {
  private readonly names = new Set<string>()

  /** Takes the fields that each instance noted. */
  constructor(notes: Iterable<string>[]) {
    for (const note of notes) {
      const fields = [...note]
      // Older notes only say that some binding changed. With newer ones, it is known which.
      const isPrecise = fields.some((field) => field.startsWith(BINDING))
      for (const field of fields)
        if (!isPrecise || field !== 'boundVariables') this.names.add(field)
    }
  }

  get hasAllBindings(): boolean {
    return this.names.has('boundVariables')
  }

  hasBinding(field: string): boolean {
    return this.hasAllBindings || this.names.has(BINDING + field)
  }

  /** Whether the copy keeps its value, itself or for the variable that it bound it to. */
  has(copy: SceneNode, field: string): boolean {
    return this.names.has(field) || (field in copy.boundVariables && this.hasBinding(field))
  }
}
