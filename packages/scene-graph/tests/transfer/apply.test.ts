import { describe, expect, test } from 'bun:test'

import {
  applyGraphTransfer,
  CommittedGraphEventError,
  getSharedStyles,
  type SceneGraph
} from '@kalka/scene-graph'

import { box, frame, stage, type Stage } from '../helpers/stage'
import { copying, planOf } from './copying'

/** A copy of a card with a box in it, and of a variable. */
function cardCopy() {
  const { from, to, plan } = copying(frame('Card', {}, box('Box')))
  const spacing = from.graph.createCollection('Spacing')
  from.graph.createVariable('Small', 'FLOAT', spacing.id, 12)
  return { to, graph: to.graph, plan: plan('Card') }
}

/** All that a copy could add to a document. */
const contents = (graph: SceneGraph) => ({
  layers: [...graph.nodeIds()],
  variables: [...graph.variables.keys()],
  collections: [...graph.variableCollections.keys()],
  modes: [...graph.activeMode],
  images: [...graph.images.keys()]
})

describe('a copy into another document', () => {
  test('is announced once all of it is there, and cannot be made twice', () => {
    const { to, graph, plan } = cardCopy()
    const seen: string[][] = []
    graph.onNodeEvents({ created: () => seen.push(to.inside(plan.rootIds[0])) })
    applyGraphTransfer(graph, plan)
    expect(seen).toEqual([['Box'], ['Box']])
    expect(() => applyGraphTransfer(graph, plan)).toThrow('Transfer identity collision')
  })

  test('leaves nothing, and tells no one, if it fails halfway', () => {
    const { graph, to, plan } = cardCopy()
    const before = contents(graph)
    let told = 0
    graph.onNodeEvents({ created: () => told++ })
    const create = graph.createNodeWithId.bind(graph)
    let layers = 0
    graph.createNodeWithId = (...args) => {
      layers++
      if (layers > 1) throw new Error('Out of room')
      return create(...args)
    }

    expect(() => applyGraphTransfer(graph, plan)).toThrow('Out of room')
    expect(layers).toBe(2)
    expect(contents(graph)).toEqual(before)
    expect(to.inside(to.page)).toEqual([])
    expect(told).toBe(0)
  })

  test('stays if it is a listener that fails', () => {
    const { graph, to, plan } = cardCopy()
    graph.onNodeEvents({
      created: () => {
        throw new Error('Listener')
      }
    })
    expect(() => applyGraphTransfer(graph, plan)).toThrow(CommittedGraphEventError)
    expect(to.inside(plan.rootIds[0])).toEqual(['Box'])
  })
})

describe('a plan that was changed since it was made', () => {
  type Plan = ReturnType<typeof planOf>
  const changes: [string, (plan: Plan, graph: SceneGraph) => unknown, string][] = [
    [
      'to put a variable in a collection of the document',
      ({ variables: [variable] }, graph) => {
        variable.collectionId = [...graph.variableCollections.keys()][0]
      },
      'Invalid variable membership'
    ],
    [
      'to bind a missing variable',
      ({ nodes: [card] }) => {
        card.props.boundVariables = { paddingLeft: 'missing' }
      },
      'Missing variable transfer mapping'
    ],
    [
      'to override a missing layer',
      ({ nodes: [card] }) => card.props.instanceOverrides?.descendants.set('missing', new Map()),
      'Missing node transfer mapping'
    ],
    [
      'to have a layer twice',
      ({ rootIds, nodes }) => rootIds.push(nodes[1].id),
      'Invalid transfer root topology'
    ]
  ]
  test.each(changes)('%s is refused before anything is added', (_, change, message) => {
    const { graph, plan } = cardCopy()
    const existing = graph.createCollection('Existing')
    const before = contents(graph)
    change(plan, graph)
    expect(() => applyGraphTransfer(graph, plan)).toThrow(message)
    expect(contents(graph)).toEqual(before)
    expect(existing.variableIds).toEqual([])
  })
})

test('a copied style gets another id if the document has a style with that one', () => {
  const ID = '1:42'
  const addStyle = ({ graph }: Stage, page: string, name: string) => {
    const { id, source } = graph.createNode('RECTANGLE', page, {
      name,
      sharedStyleType: 'FILL',
      internalOnly: true
    })
    graph.setNodeFieldsRaw(id, { source: { ...source, id: ID } })
  }
  const [from, to] = [stage(box('Box', { fillStyleId: ID })), stage()]
  const styles = from.graph.addPage('Styles').id
  from.graph.updateNode(styles, { internalOnly: true })
  addStyle(from, styles, 'Copied')
  addStyle(to, to.page, 'Existing')

  applyGraphTransfer(to.graph, planOf(from, to, 'Box', [styles]))
  const { fillStyleId } = to.layer('Box')
  const byId = new Map(getSharedStyles(to.graph, 'fill').map(({ id, name }) => [id, name]))
  expect(fillStyleId).not.toBe(ID)
  expect(byId.get(fillStyleId ?? '')).toBe('Copied')
  expect(byId.get(ID)).toBe('Existing')
})
