import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** Someone who works on a document with the tools that agents have. */
export class Agent {
  readonly figma: FigmaAPI

  constructor(readonly graph = new SceneGraph()) {
    this.figma = new FigmaAPI(graph)
  }

  get pageId(): string {
    return this.graph.getPages()[0].id
  }

  /** Runs a tool by its name, and gives what it answers. */
  run(name: string, input: Record<string, unknown> = {}): unknown {
    const tool = ALL_TOOLS.find((candidate) => candidate.name === name)
    if (!tool) throw new Error(`Agents have no ${name}`)
    return tool.execute(this.figma, input)
  }

  /** A layer as it is now. */
  layer(id: string): SceneNode {
    const layer = this.graph.getNode(id)
    if (!layer) throw new Error(`Layer ${id} is gone`)
    return layer
  }
}
