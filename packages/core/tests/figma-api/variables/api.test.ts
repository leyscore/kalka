import { describe, expect, test } from 'bun:test'

import { UNSUPPORTED_PLUGIN_API } from '@kalka/core/figma-api'
import type { VariableType } from '@kalka/scene-graph'

import { paint, Script } from '../helpers/script'

const SHADOW = {
  type: 'DROP_SHADOW' as const,
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 4,
  spread: 0,
  visible: true,
  blendMode: 'NORMAL' as const
}

function theme() {
  const figma = new Script()
  const { variables } = figma
  const collection = variables.createVariableCollection('Theme')
  const add = (name: string, type: VariableType) => variables.createVariable(name, collection, type)
  return { figma, variables, collection, add }
}

describe('figma.variables', () => {
  test('a collection keeps one mode, and names the mode it lacks', () => {
    const { collection } = theme()
    expect(() => collection.renameMode('missing', 'X')).toThrow('Invalid modeId "missing"')
    collection.removeMode(collection.addMode('Dark'))
    expect(collection.modes).toHaveLength(1)
    expect(() => collection.removeMode(collection.defaultModeId)).toThrow('at least one mode')
  })

  test('a variable is a live handle on the document', () => {
    const { figma, variables, add } = theme()
    const variable = add('radius', 'FLOAT')
    const changes = { name: 'radius/md', scopes: ['CORNER_RADIUS'] }
    Object.assign(variable, changes)
    expect(figma.graph.variables.get(variable.id)).toMatchObject(changes)
    expect(variables.getVariableById(variable.id)?.resolvedType).toBe('FLOAT')
    variable.remove()
    expect(variables.getVariableById(variable.id)).toBeNull()
  })

  test('a binding on an effect is read back as Figma does, and can be removed', () => {
    const { figma, variables, collection, add } = theme()
    const blur = add('blur', 'FLOAT')
    blur.setValueForMode(collection.defaultModeId, 20)
    const rect = figma.draw('RECTANGLE')
    const stored = () => figma.stored(rect).boundVariables['effects/0/radius']

    const bound = variables.setBoundVariableForEffect(SHADOW, 'radius', blur)
    expect(bound.radius).toBe(20)
    rect.effects = [bound]
    expect(stored()).toBe(blur.id)
    const alias = { type: 'VARIABLE_ALIAS', id: blur.id }
    expect(rect.effects[0]?.boundVariables as object).toEqual({ radius: alias })

    rect.effects = [variables.setBoundVariableForEffect(bound, 'radius', null)]
    expect(stored()).toBeUndefined()
  })

  test('a colour takes only a colour variable, and a blur only a radius', () => {
    const { variables, add } = theme()
    const size = add('size', 'FLOAT')
    const blur = { type: 'LAYER_BLUR', radius: 4, visible: true }
    const onEffect = (effect: object) => () =>
      variables.setBoundVariableForEffect(effect as typeof SHADOW, 'color', size)
    expect(() => variables.setBoundVariableForPaint(paint(0, 0, 0), 'color', size)).toThrow(
      'Cannot bind FLOAT variable to a paint color'
    )
    expect(onEffect(SHADOW)).toThrow("Cannot bind FLOAT variable to an effect's color")
    expect(onEffect(blur)).toThrow('Cannot bind "color" on a LAYER_BLUR effect')
  })
})

test('unsupported members are absent, so that scripts get the reason instead', () => {
  const figma = new Script()
  const present = Object.keys(UNSUPPORTED_PLUGIN_API).filter((member) => member in figma)
  expect(present).toEqual([])
})
