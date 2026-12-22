import { expect, test } from 'bun:test'

import { add } from '#core-tests/helpers/sketch'

import { SceneGraph } from '@kalka/scene-graph'

import { named, reopen } from './reopen'

test.each(['MULTIPLY', 'SCREEN', 'PASS_THROUGH'] as const)(
  'a layer that blends as %s still does in the saved file',
  async (blendMode) => {
    const graph = new SceneGraph()
    add(graph, 'ELLIPSE', 'Dot', { width: 80, height: 80, blendMode })
    expect(named(await reopen(graph), 'Dot').blendMode).toBe(blendMode)
  }
)
