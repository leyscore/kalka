import { expect, test } from 'bun:test'

import { type SceneNode, setInstanceOverride } from '@kalka/scene-graph'

import { component, stage } from '../helpers/stage'

const sides = (left: number, right: number) => ({ paddingLeft: left, paddingRight: right })

// Older files only say that the bindings of a layer were changed, and newer ones say which.
test.each(['outer', 'inner'])(
  'all bindings are kept if the %s instance claims them all, whatever the other claims',
  (claimsAll) => {
    const s = stage(
      component('Card', {
        ...sides(20, 30),
        boundVariables: { paddingLeft: 'left', paddingRight: 'right' },
        variableBindingScales: sides(1, 1)
      })
    )
    const outer = s.graph.createNode('INSTANCE', s.page)
    const inner = s.instance('Card', {}, outer.id)
    const own: Partial<SceneNode> = {
      ...sides(10, 7.5),
      boundVariables: { paddingLeft: 'own left', paddingRight: 'own right' },
      variableBindingScales: sides(0.5, 0.25)
    }
    s.graph.updateNode(inner.id, own)

    const claim = ({ instanceOverrides, id }: SceneNode, field: string) =>
      setInstanceOverride(instanceOverrides, id, inner.id, field, true)
    for (const each of [outer, inner]) claim(each, 'boundVariables')
    claim(claimsAll === 'outer' ? inner : outer, 'boundVariables/paddingLeft')

    s.graph.syncInstances(s.id('Card'))
    expect(inner).toMatchObject(own)
  }
)
