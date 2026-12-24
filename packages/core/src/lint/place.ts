import type { Color, NodeType, SceneGraph, SceneNode } from '@kalka/scene-graph'
import { compositeOver } from '@kalka/scene-graph/color'

/** Whether what is inside a layer of this type belongs to a component. */
export function ownsComponentTree(type: NodeType): boolean {
  return type === 'COMPONENT' || type === 'COMPONENT_SET' || type === 'INSTANCE'
}

/** The color a solid fill draws with: its variable's in this layer's mode, or its own. */
export function fillColor(graph: SceneGraph, layer: SceneNode, index: number): Color {
  const variableId = layer.boundVariables[`fills/${index}/color`]
  const bound = variableId && graph.resolveColorVariableForNode(layer.id, variableId)
  return bound || layer.fills[index].color
}

/** A solid fill's color, as transparent as the fill draws it. */
function drawnColor(graph: SceneGraph, layer: SceneNode, index: number): Color {
  const color = fillColor(graph, layer, index)
  return { ...color, a: color.a * layer.fills[index].opacity }
}

/** The color of a layer's first visible solid fill, as transparent as it is drawn. */
export function solidColor(graph: SceneGraph, layer: SceneNode): Color | null {
  const index = layer.fills.findIndex((fill) => fill.visible && fill.type === 'SOLID')
  return index === -1 ? null : drawnColor(graph, layer, index)
}

/**
 * The one color a layer shows with `behind` under it. Null when there is none to measure: a
 * gradient or a picture shows through, or nothing opaque is under translucent paint.
 */
function shownColor(graph: SceneGraph, layer: SceneNode, behind: () => Color | null): Color | null {
  const translucent: Color[] = []
  let ground: Color | null = null
  for (let index = layer.fills.length - 1; index >= 0 && !ground; index--) {
    const fill = layer.fills[index]
    if (!fill.visible || fill.opacity === 0) continue
    if (fill.type !== 'SOLID') return null
    const color = drawnColor(graph, layer, index)
    if (color.a >= 1) ground = color
    else translucent.push(color)
  }
  ground ??= behind()
  return ground && translucent.reduceRight((under, color) => compositeOver(color, under), ground)
}

/**
 * The inside of a layer, shared by every layer it directly holds. A walk makes one per container
 * on the way down, so what a rule asks of the ancestors is known without climbing to them again.
 */
export class Place {
  /** Layers from the root of the check down to one inside `holder`. */
  readonly depth: number
  /** Whether the layers here belong to a component or an instance. */
  readonly inComponent: boolean
  private behind: Color | null | undefined

  constructor(
    readonly graph: SceneGraph,
    readonly holder: SceneNode,
    readonly outer: Place | null
  ) {
    this.depth = (outer?.depth ?? 0) + 1
    this.inComponent = (outer?.inComponent ?? false) || ownsComponentTree(holder.type)
  }

  /** The color behind the layers here, through translucent paint; null when it is not one color. */
  get backdrop(): Color | null {
    if (this.behind === undefined)
      this.behind = shownColor(this.graph, this.holder, () => this.outer?.backdrop ?? null)
    return this.behind
  }

  /** The names from the root of the check down to `layer`, which is here. */
  pathTo(layer: SceneNode): string[] {
    const names = [layer.name, this.holder.name]
    for (let place = this.outer; place; place = place.outer) names.push(place.holder.name)
    return names.reverse()
  }
}

/** The layers directly inside `holder`, in order. */
export function* layersIn(graph: SceneGraph, holder: SceneNode): Generator<SceneNode> {
  for (const id of holder.childIds) {
    const layer = graph.getNode(id)
    if (layer) yield layer
  }
}
