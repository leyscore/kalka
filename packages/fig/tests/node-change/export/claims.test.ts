import { expect, test } from 'bun:test'

import type { SymbolOverride } from '#fig/instance-overrides/types'
import { mergeOverrides } from '#fig/node-change/export/claims'

/** What an instance changes on the layer a path of records leads to. */
function change(path: string, fields: SymbolOverride): SymbolOverride {
  const guids = path.split('/').map((id) => ({ sessionID: 1, localID: Number(id) }))
  return { guidPath: { guids }, ...fields }
}

/** The changes an instance has after `added` go into the ones it had. */
function merged(had: SymbolOverride[], added: SymbolOverride[]): SymbolOverride[] {
  mergeOverrides(had, added)
  return had
}

test('a layer changed again keeps one change, and the newest value', () => {
  const had = [change('1', { name: 'Old' }), change('2', { visible: false })]
  expect(merged(had, [change('1', { name: 'New', opacity: 0.5 })])).toEqual([
    change('1', { name: 'New', opacity: 0.5 }),
    change('2', { visible: false })
  ])
})

test('where a file changes a layer twice, the last one counts, so it takes the new value', () => {
  const had = [change('1', { name: 'Old' }), change('1', { opacity: 0.5 })]
  expect(merged(had, [change('1', { name: 'New' })])).toEqual([
    change('1', { name: 'Old' }),
    change('1', { opacity: 0.5, name: 'New' })
  ])
})

test('a layer changed for the first time gets one change, however many are added', () => {
  const added = [change('3/4', { visible: false }), change('3/4', { opacity: 0.25 })]
  expect(merged([change('3', { name: 'Kept' })], added)).toEqual([
    change('3', { name: 'Kept' }),
    change('3/4', { visible: false, opacity: 0.25 })
  ])
})

test('changes that lead to no layer stay apart', () => {
  const added = [{ name: 'Lost' }, { name: 'Lost too' }]
  expect(merged([], structuredClone(added))).toEqual(added)
})
