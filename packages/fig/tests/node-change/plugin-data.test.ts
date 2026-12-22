import { describe, expect, test } from 'bun:test'

import {
  extractBoundVariables,
  extractExportSettings,
  extractLibrarySource,
  extractTextPathBox,
  readModeConditions,
  readVariableToken
} from '#fig/node-change/index'

import type { NodeChange } from '@kalka/kiwi/fig/codec'
import { clampExportScale, KALKA_PLUGIN_DATA, KALKA_PLUGIN_ID } from '@kalka/scene-graph'

// Kalka saves what Figma has no field for as the data of a plugin, in JSON. Another program can have
// changed it since, so whatever makes no sense there is as if it was not there.

const CUT_SHORT = '{not json'

function holding(entry: keyof typeof KALKA_PLUGIN_DATA, value: unknown): NodeChange {
  const { key } = KALKA_PLUGIN_DATA[entry]
  const text = value === CUT_SHORT ? CUT_SHORT : JSON.stringify(value)
  return { pluginData: [{ pluginID: KALKA_PLUGIN_ID, key, value: text }] }
}

describe('the box of a text on a path', () => {
  const box = { x: 1, y: 2, width: 30, height: 40 }
  test.each([
    ['is read', box, box],
    ['needs a size', { ...box, width: 0 }, null],
    ['needs numbers', { ...box, x: '1' }, null],
    ['cannot be null', null, null],
    ['cannot be cut short', CUT_SHORT, null]
  ])('%s', (_what, saved, read) => {
    expect(extractTextPathBox(holding('textPathBox', saved))).toEqual(read)
  })
})

test.each([
  [{ opacity: 'VariableID:1:2', width: 3 }, { opacity: 'VariableID:1:2' }],
  [['VariableID:1:2'], {}],
  ['VariableID:1:2', {}],
  [CUT_SHORT, {}]
])('fields bound to variables, saved as %j, are %j', (saved, read) => {
  expect(extractBoundVariables(holding('boundVariables', saved))).toEqual(read)
})

describe('export settings', () => {
  test('are not at a scale that cannot be drawn', () => {
    const saved = holding('exportSettings', [{ scale: 1000, format: 'png' }])
    expect(extractExportSettings(saved)).toEqual([{ scale: clampExportScale(1000), format: 'png' }])
  })

  const png = { scale: 2, format: 'png' }
  test.each([[CUT_SHORT], [png], [[png, { scale: 1, format: 'gif' }]]])(
    'are those of Figma when Kalka’s are %j',
    (saved) => {
      const constraint = { type: 'CONTENT_SCALE', value: 1 } as const
      const figma: NodeChange = { exportSettings: [{ imageType: 'SVG', constraint }] }
      const settings = extractExportSettings({ ...figma, ...holding('exportSettings', saved) })
      expect(settings).toEqual([{ scale: 1, format: 'svg' }])
    }
  )
})

describe('the library a component is from', () => {
  const identity = { libraryId: 'kit', assetKey: 'button', revisionId: 'r1' }
  test.each([
    [
      'is read whole',
      { identity, sourceNodeId: '1:2', readOnly: true },
      { identity, sourceNodeId: '1:2', readOnly: true }
    ],
    [
      'can say only which it is',
      { identity, readOnly: 'yes' },
      { identity, sourceNodeId: null, readOnly: false }
    ],
    ['has to say which it is', { identity: { ...identity, revisionId: 1 } }, null],
    ['cannot be cut short', CUT_SHORT, null]
  ])('%s', (_what, saved, read) => {
    expect(extractLibrarySource(holding('librarySource', saved))).toEqual(read)
  })
})

describe('the unit and the expressions of a variable', () => {
  const NOTHING = { unit: undefined, expressions: undefined }
  test.each([[CUT_SHORT], [{ unit: 'furlong' }]])('are not there when saved as %j', (saved) => {
    expect(readVariableToken(holding('token', saved), { m: 8 })).toEqual(NOTHING)
  })

  test('are for the modes that still have the value they gave', () => {
    const fluid = { css: 'clamp(1rem, 4vw, 2rem)', resolved: 16 }
    const saved = holding('token', { unit: 'rem', expressions: { same: fluid, edited: fluid } })
    expect(readVariableToken(saved, { same: 16, edited: 20 })).toEqual({
      unit: 'rem',
      expressions: { same: fluid }
    })
  })

  test('are for a value that lost digits in the file, where numbers are shorter', () => {
    const third = { css: 'calc(100vw / 3)', resolved: 1234.567 }
    const saved = holding('token', { expressions: { m: third } })
    const { expressions } = readVariableToken(saved, { m: Math.fround(third.resolved) })
    expect(expressions).toEqual({ m: third })
  })
})

test.each([[42], ['  ']])('a mode has no condition when it was saved as %j', (condition) => {
  expect(readModeConditions(holding('modeConditions', { m: condition }))).toEqual({})
})
