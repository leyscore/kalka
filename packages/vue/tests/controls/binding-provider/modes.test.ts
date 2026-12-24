import { afterEach, describe, expect, test } from 'bun:test'

import { setTokens } from '#vue-tests/controls/binding-provider/tokens'
import { strikeStages } from '#vue-tests/shared/input/stage'

import { prepareModeEdit } from '#vue/controls/binding-provider/mode-edit'
import { prepareBindingEdits } from '#vue/controls/binding-provider/prepare-edits'
import { resolveEffectiveBindingValue } from '#vue/controls/binding-provider/resolution'

afterEach(strikeStages)

/** The width of both boxes bound to one size, 8 wide and 24 in the large mode. */
function boundWidths() {
  const t = setTokens()
  const size = t.size('Space', 8, 24)
  const targets = [t.width('normal'), t.width('large')]
  for (const target of targets) t.provider.bind(target, size)
  return { ...t, size, targets }
}

describe('a size bound to layers of different modes', () => {
  test('has the value of the mode of each, which is mixed for both', () => {
    const { provider, size, targets } = boundWidths()
    expect(targets.map((target) => provider.resolve(size, target))).toEqual([8, 24])
    expect(provider.getState(targets)).toBe('mixed')
    expect(provider.getState(targets.slice(0, 1))).toBe('bound')
  })

  test('is edited in the mode of the layer alone', () => {
    const { provider, size, values, width } = boundWidths()
    provider.prepareEdit?.(size, width('large'))?.set(32)
    expect(values(size)).toEqual([8, 32])
  })

  test('is edited once per mode, even if the layers change mode before that', () => {
    const { editor, id, provider, size, targets, values } = boundWidths()
    const edits = prepareBindingEdits(provider, [...targets, ...targets]) ?? []
    expect(new Set(edits.map(({ key }) => key)).size).toBe(2)
    expect(edits).toHaveLength(2)

    editor.graph.updateNode(id('large'), { variableModes: {} })
    editor.undo.runBatch('Edit a size', () => {
      for (const edit of edits) edit.set(12)
    })
    expect(values(size)).toEqual([12, 12])
    editor.undoAction()
    expect(values(size)).toEqual([8, 24])

    edits[1]?.set(20)
    expect(values(size)).toEqual([8, 20])
    edits[1]?.restore?.()
    expect(values(size)).toEqual([8, 24])
  })
})

describe('a size that names another', () => {
  test('is read in the mode that the layer has for the other', () => {
    const { editor, sizes, id, size, width } = boundWidths()
    const { graph } = editor
    const themes = graph.createCollection('Themes')
    graph.addMode(themes.id, 'night', 'Night')
    const named = graph.createVariable('Named', 'FLOAT', themes.id, 4).id
    editor.updateVariableValue(named, 'night', 64)
    graph.updateNode(id('large'), { variableModes: { [sizes.id]: 'large', [themes.id]: 'night' } })
    editor.updateVariableValue(size, 'large', { aliasId: named })
    expect(resolveEffectiveBindingValue(editor, size, width('large'))).toBe(64)

    editor.updateVariableValue(named, 'night', { aliasId: size })
    expect(resolveEffectiveBindingValue(editor, size, width('large'))).toBeUndefined()
  })

  test('is given a value of its own by an edit, and the name back by an undo', () => {
    const t = setTokens()
    const shared = t.size('Shared', 8)
    const local = t.size('Local', 0)
    const alias = { aliasId: shared }
    t.editor.updateVariableValue(local, t.sizes.defaultModeId, alias)
    const target = t.width('normal')
    const edit = prepareModeEdit<number>(t.editor, local, target, () => {
      const value = resolveEffectiveBindingValue(t.editor, local, target)
      return typeof value === 'number' ? value : undefined
    })
    if (!edit) throw new Error('The size cannot be edited')
    expect(edit.value).toBe(8)

    t.editor.undo.runBatch('Edit a size', () => edit.set(16))
    expect(t.values(local)).toEqual([16, 0])
    t.editor.undoAction()
    expect(t.values(local)).toEqual([alias, 0])
    edit.set(24)
    edit.restore()
    expect(t.values(local)).toEqual([alias, 0])
    expect(t.values(shared)).toEqual([8, 8])
  })
})

describe('a binding is unresolved', () => {
  test('when the size has no value in the mode, or names one that is gone', () => {
    const { editor, provider, size, width } = boundWidths()
    delete editor.getVariable(size)?.valuesByMode.large
    expect(provider.getState([width('large')])).toBe('unresolved')
    editor.updateVariableValue(size, 'large', { aliasId: 'gone' })
    expect(provider.getState([width('large')])).toBe('unresolved')
  })

  test('when the size is gone; the layer still says which it was', () => {
    const { editor, provider, size, targets, width } = boundWidths()
    editor.graph.variables.delete(size)
    expect(provider.getBindingId(width('large'))).toBe(size)
    expect(provider.getBound(width('large'))).toBeUndefined()
    expect(provider.getState(targets)).toBe('unresolved')
  })
})

test('layers bound to different things are mixed, even if none is left, and cannot be edited', () => {
  const t = boundWidths()
  const { graph } = t.editor
  graph.variables.delete(t.size)
  const mixed = () => {
    expect(t.provider.getState(t.targets)).toBe('mixed')
    expect(prepareBindingEdits(t.provider, t.targets)).toBeUndefined()
  }
  t.provider.unbind(t.width('large'))
  mixed()
  const other = graph.createVariable('Other', 'FLOAT', t.sizes.id, 12).id
  t.provider.bind(t.width('large'), other)
  graph.variables.delete(other)
  mixed()
  expect(t.targets.map((target) => t.provider.getBindingId(target))).toEqual([t.size, other])
})
