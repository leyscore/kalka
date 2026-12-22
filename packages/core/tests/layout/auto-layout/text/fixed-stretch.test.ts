import { describe, expect, test } from 'bun:test'

import { computeAllLayouts, SceneGraph } from '@kalka/core'
import type { SceneNode } from '@kalka/scene-graph'

// From a real file: a label of a fixed height, 16, that fills a row as high as its content.
// Figma makes the row 16 high; the browser counts only the text of a label it stretches, and the
// CSS of the layers does not say otherwise yet.
describe.each(['HORIZONTAL', 'VERTICAL'] as const)(
  'a label that fills a %s frame',
  (layoutMode) => {
    /** A size along the frame, and across it. */
    const sized = (along: number, across: number) =>
      layoutMode === 'HORIZONTAL'
        ? { width: along, height: across }
        : { width: across, height: along }
    const across = ({ width, height }: SceneNode) => (layoutMode === 'HORIZONTAL' ? height : width)
    const along = ({ width, height }: SceneNode) => (layoutMode === 'HORIZONTAL' ? width : height)

    test.failing('gives it the size it has across', () => {
      const graph = new SceneGraph()
      const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
        ...sized(332, 16),
        layoutMode,
        itemSpacing: 8,
        counterAxisAlign: 'CENTER',
        primaryAxisSizing: 'FIXED',
        counterAxisSizing: 'HUG'
      })
      const bullet = graph.createNode('RECTANGLE', frame.id, sized(10, 10))
      const label = graph.createNode('TEXT', frame.id, {
        ...sized(314, 16),
        text: 'Categoria Ouro',
        textAutoResize: 'NONE',
        layoutAlignSelf: 'STRETCH',
        layoutGrow: 1
      })
      // The second pass must find nothing left to change.
      for (let pass = 0; pass < 2; pass++) computeAllLayouts(graph)

      expect(across(frame)).toBe(16)
      expect([along(label), across(label)]).toEqual([314, 16])
      expect(layoutMode === 'HORIZONTAL' ? bullet.y : bullet.x).toBe(3)

      // Once the frame has a size of its own, the label takes that one.
      graph.updateNode(frame.id, { ...sized(332, 12), counterAxisSizing: 'FIXED' })
      computeAllLayouts(graph)
      expect(across(label)).toBe(12)
    })
  }
)
