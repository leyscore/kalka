import { describe, expect, test } from 'bun:test'

import { box, component, stage } from '#scene-graph-tests/helpers/stage'
import { addTokens, BLUE, RED } from '#scene-graph-tests/helpers/tokens'

import { getInstanceOverride, type SceneNode } from '@kalka/scene-graph'

const FILL = 'fills/0/color'
const fills: SceneNode['fills'] = [{ type: 'SOLID', color: RED, visible: true, opacity: 1 }]

/** A button whose fill and opacity follow variables, and an instance of it. */
function boundButton() {
  const s = stage(component('Button', {}, box('Fill', { fills })))
  const { graph, id } = s
  addTokens(graph, { faint: [0.5], solid: [1], red: [RED], blue: [BLUE] })
  graph.bindVariable(id('Fill'), FILL, 'red')
  graph.bindVariable(id('Button'), 'opacity', 'faint')
  const instance = s.instance('Button')
  return {
    graph,
    id,
    instance,
    fill: s.within(instance, 'Fill'),
    overridden: (layer: SceneNode) =>
      getInstanceOverride(instance.instanceOverrides, instance.id, layer.id, 'boundVariables'),
    sync: () => graph.syncInstances(id('Button'))
  }
}

describe('a variable bound in an instance', () => {
  test('counts as a change of its own, on it or in it, which a sync leaves', () => {
    const { graph, instance, fill, overridden, sync } = boundButton()
    expect([instance, fill].map(overridden)).toEqual([undefined, undefined])
    graph.bindVariable(instance.id, 'opacity', 'solid')
    graph.bindVariable(fill.id, FILL, 'blue')
    expect([instance, fill].map(overridden)).toEqual([true, true])

    sync()
    expect(instance.boundVariables.opacity).toBe('solid')
    expect(fill.boundVariables[FILL]).toBe('blue')
  })
})

describe('removing a variable', () => {
  test('tells of the layers that were bound to it, and no others', () => {
    const { graph, id } = stage(box('Bound'), box('Other'))
    addTokens(graph, { faint: [0.5] })
    graph.bindVariable(id('Bound'), 'opacity', 'faint')
    const told: [string, string[]][] = []
    graph.onNodeEvents({
      updated: (changed, changes) => told.push([changed, Object.keys(changes)])
    })

    graph.removeVariable('faint')
    expect(new Set(told.map(([changed]) => changed))).toEqual(new Set([id('Bound')]))
    expect(told.flatMap(([, fields]) => fields)).toContain('boundVariables')
  })

  test('does not keep an instance from following what its component is bound to next', () => {
    const { graph, id, fill, overridden, sync } = boundButton()
    graph.removeVariable('red')
    expect(overridden(fill)).toBeUndefined()

    graph.bindVariable(id('Fill'), FILL, 'blue')
    sync()
    expect(graph.getNode(fill.id)?.boundVariables).toEqual({ [FILL]: 'blue' })
  })
})
