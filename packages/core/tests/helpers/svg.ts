import type { NodeType, SceneNode } from '@kalka/scene-graph'
import { SceneGraph } from '@kalka/scene-graph'

import { renderNodesToSVG, type SVGExportOptions } from '#core/io/formats/svg/export'

/** A page whose layers are read back as the SVG they export to. */
export class SVGPage {
  readonly graph = new SceneGraph()
  readonly id = this.graph.getPages()[0].id

  add(type: NodeType, props: Partial<SceneNode> = {}, parent?: SceneNode): SceneNode {
    return this.graph.createNode(type, parent?.id ?? this.id, props)
  }

  /** The file the layers make, or null when they draw nothing. */
  export(layers: readonly SceneNode[], options?: SVGExportOptions): string | null {
    const ids = layers.map(({ id }) => id)
    return renderNodesToSVG(this.graph, this.id, ids, options)
  }

  /** The file's lines without indentation: the opening `<svg>`, what it draws, and its end. */
  lines(...layers: SceneNode[]): string[] {
    const file = this.export(layers, { xmlDeclaration: false })
    if (file === null) throw new Error('The layers draw nothing')
    return file.split('\n').map((line) => line.trim())
  }

  /** What stands inside the `<svg>` element. */
  drawing(...layers: SceneNode[]): string[] {
    return this.lines(...layers).slice(1, -1)
  }
}

/** What one layer alone on a page draws. */
export function drawn(type: NodeType, props: Partial<SceneNode>): string[] {
  const page = new SVGPage()
  return page.drawing(page.add(type, props))
}
