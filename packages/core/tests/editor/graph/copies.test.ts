import { describe, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '#core-tests/helpers/assert'
import { box, component, stage, words } from '#core-tests/helpers/stage'
import { addVariables } from '#core-tests/helpers/variables'

import type { Fill, SceneNode } from '@kalka/scene-graph'
import { colorToFill } from '@kalka/scene-graph/color'

import { snapshotSubtree } from '#core/editor/history/subtree'

const BINDING = 'fills/0/color'

/** A component with a shape that has a bound colour, and text with a bold run. */
function bound() {
  const drawn = stage([
    component(
      'Button',
      {},
      box('Back', { fills: [colorToFill('#aabbcc')] }),
      words('Label', {
        text: 'Hello',
        styleRuns: [{ start: 0, length: 5, style: { fontWeight: 700 } }]
      })
    )
  ])
  const { editor, id } = drawn
  const { graph } = editor
  const [ink, paper] = [colorToFill('#111111').color, colorToFill('#eeeeee').color]
  addVariables(editor, 'Colours', ['Day'], { ink: [ink], paper: [paper] })
  graph.bindVariable(id('Back'), BINDING, 'ink')
  return { ...drawn, graph }
}
type Bound = ReturnType<typeof bound>

const parts = ({ graph }: Bound, of: SceneNode) =>
  of.childIds.map((each) => getNodeOrThrow(graph, each))
const ways: [string, (on: Bound) => SceneNode[]][] = [
  [
    'a clone',
    (on) => parts(on, expectDefined(on.graph.cloneTree(on.id('Button'), on.page), 'clone'))
  ],
  ['an instance', (on) => parts(on, on.place('Button', 'Placed'))],
  [
    'a snapshot',
    (on) => {
      const nodes = snapshotSubtree(on.graph, on.id('Button'))
      return on.ids('Back', 'Label').map((each) => expectDefined(nodes.get(each), 'snapshot'))
    }
  ]
]

test.each(ways)('%s of a layer has what it has, and shares none of it', (_, copy) => {
  const on = bound()
  const [back, label] = copy(on)
  const pairs: [SceneNode, SceneNode, (of: SceneNode) => object][] = [
    [on.layer('Back'), back, ({ fills }) => fills],
    [on.layer('Back'), back, ({ fills }) => fills[0]],
    [on.layer('Back'), back, ({ boundVariables }) => boundVariables],
    [on.layer('Label'), label, ({ styleRuns }) => styleRuns],
    [on.layer('Label'), label, ({ styleRuns }) => styleRuns[0]]
  ]
  for (const [original, copied, of] of pairs) {
    expect(of(copied)).toEqual(of(original))
    expect(of(copied)).not.toBe(of(original))
  }
  expect(back.instanceOverrides).not.toBe(on.layer('Back').instanceOverrides)
  expect(back.source.fig).not.toBe(on.layer('Back').source.fig)
})

test.each(ways.slice(0, 2))('%s is bound to another variable on its own', (_, copy) => {
  const on = bound()
  const [back] = copy(on)
  on.graph.bindVariable(back.id, BINDING, 'paper')
  expect([on.layer('Back'), back].map(({ boundVariables }) => boundVariables[BINDING])).toEqual([
    'ink',
    'paper'
  ])
})

describe('a layer is no longer bound', () => {
  test('to a deleted variable, nor are its copies, old or new', () => {
    const { graph, id, page, layer } = bound()
    const clone = () => expectDefined(graph.cloneTree(id('Back'), page), 'clone')
    const old = clone()
    graph.removeVariable('ink')
    for (const each of [layer('Back'), old, clone()]) expect(each.boundVariables).toEqual({})
  })

  test('by a fill it no longer has, or by all its fills at once', () => {
    const { graph, id, layer } = bound()
    const [first, second]: Fill[] = [colorToFill('#ff0000'), colorToFill('#00ff00')]
    const back = id('Back')
    graph.updateNode(back, { fills: [first, second] })
    graph.bindVariable(back, BINDING, 'ink')
    graph.bindVariable(back, 'fills/1/color', 'paper')
    expect(Object.keys(layer('Back').boundVariables)).toEqual([BINDING, 'fills/1/color'])
    graph.updateNode(back, { fills: [] })
    expect(layer('Back').boundVariables).toEqual({})

    graph.setNodeFieldsRaw(back, { boundVariables: { fills: 'ink' } })
    graph.updateNode(back, { fills: [first] })
    expect(layer('Back').boundVariables).toEqual({})
  })
})
