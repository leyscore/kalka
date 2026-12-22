import { computeAllLayouts, FigmaAPI, parseFigFile, SceneGraph } from '@kalka/core'
import type { SceneNode } from '@kalka/scene-graph'

import { expectDefined } from './assert'
import { getTool } from './tools'

type ToolArgs = Record<string, unknown>

/** One document with the tools pointed at it, so a test reads as the calls an agent makes. */
export class Workbench {
  readonly figma: FigmaAPI

  constructor(readonly graph = new SceneGraph()) {
    this.figma = new FigmaAPI(graph)
  }

  static async open(path: string): Promise<Workbench> {
    const graph = await parseFigFile(await Bun.file(path).arrayBuffer())
    computeAllLayouts(graph)
    return new Workbench(graph)
  }

  /** What the tool answers. Name the shape that the test goes on to read. */
  run<Answer = Record<string, unknown>>(tool: string, args: ToolArgs = {}): Answer {
    return getTool(tool).execute(this.figma, args) as Answer
  }

  /** Draws a 100 by 100 layer at the origin with create_shape, unless told otherwise. */
  draw(type: string, args: ToolArgs = {}): string {
    const drawn = this.run<{ id?: string }>('create_shape', {
      type,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      ...args
    })
    return expectDefined(drawn.id, `id of the new ${type}`)
  }

  /** Puts a layer in the document without a tool, on the first page or inside another layer. */
  add(type: SceneNode['type'], changes: Partial<SceneNode> = {}, inside?: string): string {
    const parent = inside ?? this.graph.getPages()[0].id
    return this.graph.createNode(type, parent, changes).id
  }

  /** The layer as the document stores it. */
  stored(id: string): SceneNode {
    return expectDefined(this.graph.getNode(id), `stored layer ${id}`)
  }

  /** The layer as scripts see it. */
  layer(id: string) {
    return expectDefined(this.figma.getNodeById(id), `layer ${id}`)
  }
}
