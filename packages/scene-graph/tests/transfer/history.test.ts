import { expect, test } from 'bun:test'

import { applyGraphTransfer, captureTransferredState } from '@kalka/scene-graph'

import { frame } from '../helpers/stage'
import { copying } from './copying'

test('what redo brings back is the copy as it was placed, whatever happens to it later', () => {
  const { to, plan: planFor } = copying(frame('Card'))
  const plan = planFor('Card')
  const [id] = plan.rootIds
  applyGraphTransfer(to.graph, plan)
  to.graph.updateNode(id, { x: 120, y: 60 })

  const [saved] = captureTransferredState(to.graph, plan).nodes
  to.graph.updateNode(id, { x: 200 })
  expect(saved.props).toMatchObject({ x: 120, y: 60 })
  expect(plan.nodes[0].props.x).toBe(0)

  to.graph.deleteNode(id)
  expect(() => captureTransferredState(to.graph, plan)).toThrow('Missing transferred node')
})
