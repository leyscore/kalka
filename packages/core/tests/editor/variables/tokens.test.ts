import { describe, expect, test } from 'bun:test'

import { doAndUndo } from '#core-tests/helpers/stage'
import { addVariables } from '#core-tests/helpers/variables'

import { createEditor } from '@kalka/core/editor'

const CLAMP = 'clamp(1rem, 4vw, 1.5rem)'

function theme() {
  const editor = createEditor()
  addVariables(editor, 'Theme', ['light', 'dim', 'dark'], {
    Gutter: [24, 20, 16],
    Radius: [4, 4, 4]
  })
  const { variables, variableCollections } = editor.graph
  const collection = () => variableCollections.get('Theme')
  return {
    editor,
    gutter: () => variables.get('Gutter'),
    collection,
    modes: () => [collection()?.defaultModeId, collection()?.modes.map(({ modeId }) => modeId)],
    variable: (id: string) => variables.get(id),
    order: () => collection()?.variableIds
  }
}

describe('what a variable is as a token', () => {
  test('is set in one step, and undoing it leaves no trace', () => {
    const { editor, gutter } = theme()
    const fields = {
      unit: 'rem' as const,
      scopes: ['GAP' as const],
      expressions: { light: { css: CLAMP, resolved: 24 } },
      codeSyntax: { WEB: 'var(--gutter)' },
      description: 'Space between cards',
      hiddenFromPublishing: true
    }
    const plain = Object.keys(gutter() ?? {})
    const set = doAndUndo(editor, gutter, () => editor.updateVariableToken('Gutter', fields))
    expect(set).toMatchObject(fields)
    editor.undoAction()
    expect(Object.keys(gutter() ?? {}).sort()).toEqual(plain.sort())
  })

  test('is cleared field by field, down to an empty description', () => {
    const { editor, gutter } = theme()
    editor.updateVariableToken('Gutter', { unit: 'rem', scopes: ['GAP'], description: 'Gap' })
    editor.updateVariableToken('Gutter', { unit: undefined, description: undefined })
    expect(gutter()).not.toHaveProperty('unit')
    expect(gutter()).toMatchObject({ scopes: ['GAP'], description: '' })
  })

  test('is copied with the variable, which goes right after it', () => {
    const { editor, order, variable } = theme()
    editor.updateVariableToken('Gutter', { unit: 'rem', scopes: ['GAP'] })
    let copy: string | undefined
    doAndUndo(editor, order, () => {
      copy = editor.duplicateVariable('Gutter', 'Gutter copy')
    })
    expect(order()).toEqual(['Gutter', copy ?? 'no copy', 'Radius'])
    expect(variable(copy ?? '')).toMatchObject({
      name: 'Gutter copy',
      unit: 'rem',
      scopes: ['GAP'],
      valuesByMode: { light: 24, dim: 20, dark: 16 }
    })
  })
})

describe('the CSS expression of a value', () => {
  test('follows its number and goes when the value becomes another variable', () => {
    const { editor, gutter } = theme()
    const expressed = (resolved: number) => ({ light: { css: CLAMP, resolved } })
    editor.updateVariableToken('Gutter', { expressions: expressed(24) })
    const change = (value: number | { aliasId: string }) =>
      doAndUndo(
        editor,
        () => gutter()?.expressions,
        () => editor.updateVariableValue('Gutter', 'light', value)
      )
    expect(change(20)).toEqual(expressed(20))
    expect(change({ aliasId: 'Radius' })).toBeUndefined()
  })
})

test('the values of one drag undo together, and the next drag apart', () => {
  const { editor, gutter } = theme()
  const drag = (key: string, ...values: number[]) => {
    for (const value of values) editor.updateVariableValue('Gutter', 'light', value, key)
  }
  drag('first', 25, 26, 27)
  drag('second', 30, 31)
  const seen = [1, 2].map(() => {
    editor.undoAction()
    return gutter()?.valuesByMode.light
  })
  expect(seen).toEqual([27, 24])
})

describe('the list of a collection', () => {
  test('is put in another order', () => {
    const { editor, order } = theme()
    const moved = doAndUndo(editor, order, () =>
      editor.setVariableOrder('Theme', ['Radius', 'Gutter'])
    )
    expect(moved).toEqual(['Radius', 'Gutter'])
  })

  test('has a removed variable back in its place', () => {
    const { editor, order } = theme()
    expect(doAndUndo(editor, order, () => editor.removeVariable('Gutter'))).toEqual(['Radius'])
  })
})

describe('modes', () => {
  test('the default comes first, and undo gives the others their places back', () => {
    const { editor, modes } = theme()
    const after = doAndUndo(editor, modes, () => editor.setDefaultMode('Theme', 'dark'))
    expect(after).toEqual(['dark', ['dark', 'light', 'dim']])
  })

  test('undo reaches a collection that was itself brought back by undo', () => {
    const { editor, modes } = theme()
    const before = modes()
    editor.setDefaultMode('Theme', 'dark')
    editor.removeCollection('Theme')
    expect(modes()).toEqual([undefined, undefined])
    editor.undoAction()
    editor.undoAction()
    expect(modes()).toEqual(before)
  })

  test('apply under a condition, trimmed, until it is emptied', () => {
    const { editor, collection } = theme()
    const condition = () => collection()?.modes.find(({ modeId }) => modeId === 'dark')?.condition
    const set = (to: string) =>
      doAndUndo(editor, condition, () => editor.setModeCondition('Theme', 'dark', to))
    expect(set('  @media (prefers-color-scheme: dark) ')).toBe(
      '@media (prefers-color-scheme: dark)'
    )
    expect(set(' ')).toBeUndefined()
  })

  test('switch on an attribute a stylesheet can select on, until it is emptied', () => {
    const { editor, collection } = theme()
    const attribute = () => collection()?.modeAttribute
    const set = (to: string) =>
      doAndUndo(editor, attribute, () => editor.setModeAttribute('Theme', to))
    expect(set(' data-scheme ')).toBe('data-scheme')
    editor.setModeAttribute('Theme', 'data scheme"]')
    expect(attribute()).toBe('data-scheme')
    expect(set('  ')).toBeUndefined()
  })
})
