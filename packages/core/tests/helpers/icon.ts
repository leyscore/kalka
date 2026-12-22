import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { isIconModified, readIcon, SceneGraph, type SceneNode } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'
import type { Color, Size } from '@kalka/scene-graph/primitives'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@kalka/scene-graph/resize'

import { placeIcon, recolorIcon, swapIcon } from '#core/icons/render'
import { buildIconData } from '#core/icons/svg'

const BOX = 24
const INK = parseColor('#000000')

/** An icon of the set `test`, drawn from the inside of an SVG with a 24 px view box. */
const drawn = (body: string, name: string, size: number) =>
  buildIconData({ body, width: BOX, height: BOX }, { prefix: 'test', name }, size)

/** An icon on the first page of a document, looked at as it is now rather than when placed. */
export class PlacedIcon {
  constructor(
    readonly graph: SceneGraph,
    private readonly id: string
  ) {}

  /** Places `body` in a document of its own; `named: false` for artwork that is in no set. */
  static of(body: string, { size = BOX, named = true } = {}): PlacedIcon {
    const graph = new SceneGraph()
    const options = { size, color: INK, identity: named }
    const icon = drawn(body, 'icon', size)
    return new PlacedIcon(graph, placeIcon(graph, graph.getPages()[0].id, icon, options).id)
  }

  get frame(): SceneNode {
    const frame = this.graph.getNode(this.id)
    if (!frame) throw new Error('The icon is gone')
    return frame
  }

  get paths(): SceneNode[] {
    return this.graph.getChildren(this.id)
  }

  /** Whether its drawing differs from the one its set gave it. */
  get edited(): boolean {
    return isIconModified(this.graph, this.frame)
  }

  recolor(color: Color): void {
    recolorIcon(this.graph, this.id, color)
  }

  swap(body: string, name: string, size = BOX): void {
    swapIcon(this.graph, this.id, drawn(body, name, size))
  }

  /** Resizes the frame as its handles do: the paths follow by their constraints. */
  resize(width: number, height: number): void {
    const { graph, id } = this
    const before: Size = { width: this.frame.width, height: this.frame.height }
    const inside = collectResizeDescendants(graph, id)
    graph.updateNode(id, { width, height })
    if (!inside) throw new Error('The icon has no paths to resize')
    const moved = computeConstrainedResizeChanges(graph, id, before, { width, height }, inside)
    for (const [path, changes] of moved) graph.updateNode(path, changes)
  }

  /** The same icon in the document saved and opened again. */
  async reopened(): Promise<PlacedIcon> {
    const file = await exportFigFile(this.graph)
    const graph = await parseFigFile(file.slice().buffer)
    const icons = [...graph.getAllNodes()].filter((node) => readIcon(node))
    if (icons.length !== 1) throw new Error(`Found ${icons.length} icons in the saved document`)
    return new PlacedIcon(graph, icons[0].id)
  }
}
