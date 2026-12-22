import { countBy } from 'es-toolkit/array'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { HelperCall, type JSXValue } from './value'

/** The document being written as JSX, with what its layers look up in it. */
export class ExportSource {
  private variableNames: Record<string, number> | undefined

  constructor(readonly graph: SceneGraph) {}

  parentOf(layer: SceneNode): SceneNode | undefined {
    return layer.parentId === null ? undefined : this.graph.getNode(layer.parentId)
  }

  /** A variable by name, or by ID when `designVar` could not tell it from another. */
  variable(id: string): JSXValue {
    const name = this.graph.variables.get(id)?.name
    if (name === undefined) return id
    this.variableNames ??= countBy([...this.graph.variables.values()], (variable) => variable.name)
    return this.variableNames[name] === 1 ? new HelperCall('designVar', name) : id
  }
}
