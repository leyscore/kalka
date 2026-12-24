import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { SVGDrawing } from '#core/io/formats/svg/import'

/** What a drawing becomes once imported on an empty page. */
export class ImportedSVG {
  readonly graph = new SceneGraph()
  readonly root: SceneNode

  /** The markup inside `<svg>`, with the attributes that size it. */
  constructor(drawing: string, attributes = 'viewBox="0 0 100 100"') {
    const parentId = this.graph.getPages()[0].id
    const markup = `<svg ${attributes}>${drawing}</svg>`
    const root = SVGDrawing.read(markup)?.addTo(this.graph, { parentId })
    if (!root) throw new Error('Nothing was imported')
    this.root = root
  }

  layers(of: SceneNode = this.root): SceneNode[] {
    return this.graph.getChildren(of.id)
  }

  /** Each vector or text drawn, however deep. */
  drawn(within: SceneNode = this.root): SceneNode[] {
    const inside = this.layers(within)
    if (inside.length === 0) return [within]
    return inside.flatMap((layer) => this.drawn(layer))
  }

  /**
   * The layers below the root, a line each, indented under what holds them: type, name, then
   * the box in the drawing's own coordinates as `x y width height`.
   */
  outline(): string {
    const lines: string[] = []
    const visit = (parent: SceneNode, indent: string, left: number, top: number) => {
      for (const layer of this.layers(parent)) {
        const box = [left + layer.x, top + layer.y, layer.width, layer.height]
        const words = [layer.type, layer.name, ...box.map(Math.round)]
        if (layer.isMask) words.push(`${layer.maskType} mask`)
        if (layer.opacity < 1) words.push(`at ${layer.opacity * 100}%`)
        lines.push(indent + words.join(' '))
        visit(layer, `${indent}  `, box[0], box[1])
      }
    }
    visit(this.root, '', 0, 0)
    return lines.join('\n')
  }
}

/** Lines written indented in a test, without the indentation they share. */
export function outline(text: string): string {
  const lines = text.split('\n').filter((line) => line.trim())
  const shared = Math.min(...lines.map((line) => line.search(/\S/)))
  return lines.map((line) => line.slice(shared).trimEnd()).join('\n')
}
