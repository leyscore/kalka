import { expect, test } from 'bun:test'

import { BLUE, idOf, layer, openLayers, RED, solidPaint } from '#fig-tests/helpers/records'

import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'

type Kind = 'COLOR' | 'FLOAT' | 'ALIAS'
type Reference = { guid: GUID } | { assetRef: { key: string; version: string } }

const LIGHT = { sessionID: 10, localID: 1 }
const DARK = { sessionID: 10, localID: 2 }

function collection(fields: NodeChange = {}) {
  const variableSetModes = [
    { id: LIGHT, name: 'Light' },
    { id: DARK, name: 'Dark' }
  ]
  return layer('VARIABLE_SET', { variableSetModes, ...fields })
}

/** A variable of a collection, with one value for each mode given. */
function variable(
  set: Reference,
  type: Exclude<Kind, 'ALIAS'>,
  values: Array<[mode: GUID, value: object, kind?: Kind]>,
  fields: NodeChange = {}
) {
  return layer('VARIABLE', {
    variableSetID: set,
    variableResolvedType: type,
    variableDataValues: {
      entries: values.map(([modeID, value, dataType = type]) => ({
        modeID,
        variableData: { dataType, resolvedDataType: type, value }
      }))
    },
    ...fields
  })
}

const alias = (to: Reference, resolvedDataType: Exclude<Kind, 'ALIAS'>) => ({
  dataType: 'ALIAS' as const,
  resolvedDataType,
  value: { alias: to }
})

test('a frame that picks a mode shows the values of that mode', () => {
  const theme = collection()
  const paper = variable({ guid: theme.record.guid }, 'COLOR', [
    [LIGHT, { colorValue: RED }],
    [DARK, { colorValue: BLUE }]
  ])
  const scope = { variableSetID: { guid: theme.record.guid }, variableModeID: DARK }
  const frame = layer('FRAME', {
    variableModeBySetMap: { entries: [scope] },
    fillPaints: [solidPaint(RED, { colorVar: alias({ guid: paper.record.guid }, 'COLOR') })]
  })
  const { graph, at } = openLayers([theme, paper, frame])

  expect(at(frame).variableModes).toEqual({ [idOf(theme)]: '10:2' })
  expect(at(frame).boundVariables['fills/0/color']).toBe(idOf(paper))
  expect(graph.resolveColorVariableForNode(at(frame).id, idOf(paper))).toEqual(BLUE)
})

test('a number sets each field bound to it, as a percentage for opacity', () => {
  const sizes = collection()
  const half = variable({ guid: sizes.record.guid }, 'FLOAT', [[LIGHT, { floatValue: 50 }]])
  const bound = (['OPACITY', 'WIDTH'] as const).map((variableField) => ({
    variableField,
    variableData: alias({ guid: half.record.guid }, 'FLOAT')
  }))
  const frame = layer('FRAME', { opacity: 0.2, variableConsumptionMap: { entries: bound } })
  const { graph, at } = openLayers([sizes, half, frame])

  expect(at(frame)).toMatchObject({
    opacity: 0.5,
    width: 50,
    boundVariables: { opacity: idOf(half), width: idOf(half) }
  })
  expect(graph.resolveNumberVariableForNode(at(frame).id, idOf(half))).toBe(50)
})

test('library variables are found by key, through one that stands for another', () => {
  const library = (key: string) => ({ assetRef: { key, version: '1:1' } })
  const tokens = collection({ key: 'tokens', version: '1:1' })
  const teal = { r: 0.14, g: 0.39, b: 0.92, a: 1 }
  const base = variable(library('tokens'), 'COLOR', [[LIGHT, { colorValue: teal }]], {
    key: 'teal',
    version: '1:1'
  })
  const accent = variable(
    library('tokens'),
    'COLOR',
    [[LIGHT, { alias: library('teal') }, 'ALIAS']],
    { key: 'accent', version: '1:1' }
  )
  const link = layer('TEXT', {
    fillPaints: [solidPaint(RED, { colorVar: alias(library('accent'), 'COLOR') })]
  })
  const { graph, at } = openLayers([tokens, base, accent, link])

  expect(graph.resolveColorVariable(idOf(accent))).toEqual(teal)
  expect(at(link).fills).toMatchObject([{ color: teal }])
})
