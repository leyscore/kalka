import type { SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

type Turn = Partial<Pick<SceneNode, 'flipX' | 'flipY' | 'rotation'>>

/** Turning layers in place: flipped or rotated about their own middles, one undo step each. */
export function createFlipRotateActions(ctx: EditorContext) {
  function turn(label: string, nodeIds: readonly string[], how: (node: SceneNode) => [Turn, Turn]) {
    const turns = [...new Set(nodeIds)].flatMap((id) => {
      const node = ctx.graph.getNode(id)
      if (!node) return []
      const [before, after] = how(node)
      return [{ id, before, after }]
    })
    if (turns.length === 0) return
    ctx.undo.execute({
      label,
      forward: () => {
        for (const { id, after } of turns) ctx.graph.updateNode(id, after)
      },
      inverse: () => {
        for (const { id, before } of turns) ctx.graph.updateNode(id, before)
      }
    })
    ctx.requestRender()
  }

  function flipNodes(nodeIds: string[], axis: 'horizontal' | 'vertical') {
    turn('Flip', nodeIds, ({ flipX, flipY }) =>
      axis === 'horizontal' ? [{ flipX }, { flipX: !flipX }] : [{ flipY }, { flipY: !flipY }]
    )
  }

  function rotateNodes(nodeIds: string[], degrees: number) {
    turn('Rotate', nodeIds, ({ rotation }) => [
      { rotation },
      { rotation: (((rotation + degrees) % 360) + 360) % 360 }
    ])
  }

  return { flipNodes, rotateNodes }
}
