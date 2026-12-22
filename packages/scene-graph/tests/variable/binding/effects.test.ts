import { describe, expect, test } from 'bun:test'

import { box, stage } from '#scene-graph-tests/helpers/stage'
import { addTokens, TOKENS } from '#scene-graph-tests/helpers/tokens'

import { type Color, reconcileVariableBindings } from '@kalka/scene-graph'

const DIM: Color = { r: 0, g: 0, b: 0, a: 0.2 }
const GLOW: Color = { r: 1, g: 1, b: 1, a: 0.4 }

/** A card with a shadow, and a color and a length for it. */
function shadowed() {
  const { graph, id, layer } = stage(
    box('Card', {
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { ...DIM, a: 0.25 },
          offset: { x: 0, y: 4 },
          radius: 4,
          spread: 0,
          visible: true
        }
      ]
    })
  )
  addTokens(graph, { shade: [DIM, GLOW], length: [12, 12] }, ['light', 'dark'])
  return {
    graph,
    bind: (part: string, variable: string) =>
      graph.bindVariable(id('Card'), `effects/${part}`, variable),
    shadow: () => {
      reconcileVariableBindings(graph)
      return layer('Card').effects[0]
    }
  }
}

describe('a shadow bound to variables', () => {
  test('takes its color and each of its lengths from them', () => {
    const { bind, shadow } = shadowed()
    bind('0/color', 'shade')
    for (const part of ['radius', 'spread', 'offsetY']) bind(`0/${part}`, 'length')
    expect(shadow()).toMatchObject({
      color: DIM,
      radius: 12,
      spread: 12,
      offset: { x: 0, y: 12 }
    })
  })

  test('follows the mode', () => {
    const { graph, bind, shadow } = shadowed()
    bind('0/color', 'shade')
    graph.setActiveMode(TOKENS, 'dark')
    expect(shadow().color).toEqual(GLOW)
  })

  test.each([
    ['a length for its color', '0/color', 'length', 'Cannot bind FLOAT variable to effect field'],
    ['a color for its blur', '0/radius', 'shade', 'Cannot bind COLOR variable to effect field'],
    ['anything if it does not exist', '3/radius', 'length', 'out of range']
  ])('does not take %s', (_, part, variable, message) => {
    expect(() => shadowed().bind(part, variable)).toThrow(message)
  })
})
