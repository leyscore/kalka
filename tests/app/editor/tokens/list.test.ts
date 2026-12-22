import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@kalka/scene-graph'

import {
  keepUnchangedRows,
  modeAttributeText,
  reorderedVariableIds,
  searchTokenIds,
  tokenGroups
} from '@/app/editor/tokens/list'

import { BLUE, RED, themeWith } from '#tests/helpers/theme-tokens'

function rowsOf({ graph, theme, tokens }: ReturnType<typeof themeWith>) {
  return tokenGroups(graph, theme, tokens).flatMap(({ rows }) => rows)
}

describe('token groups', () => {
  test('put the tokens outside any group first', () => {
    const { graph, theme, tokens } = themeWith(
      ['brand/primary', 'COLOR', BLUE],
      ['surface', 'COLOR', RED],
      ['brand/accent', 'COLOR', RED]
    )

    const groups = tokenGroups(graph, theme, tokens)

    expect(groups.map(({ path, rows }) => [path, rows.map(({ label }) => label)])).toEqual([
      ['', ['surface']],
      ['brand', ['primary', 'accent']]
    ])
  })

  test('show what an alias gives in each mode', () => {
    const graph = new SceneGraph()
    const theme = graph.createCollection('Theme')
    const dark = graph.createMode(theme.id, 'Dark') ?? ''
    const surface = graph.createVariable('Surface', 'COLOR', theme.id, RED)
    surface.valuesByMode[dark] = BLUE
    const card = graph.createVariable('Card', 'COLOR', theme.id, { aliasId: surface.id })
    card.valuesByMode[dark] = { aliasId: surface.id }

    const [{ rows }] = tokenGroups(graph, theme, [card])

    expect(rows[0].values).toMatchObject([
      { alias: 'Surface', color: RED },
      { alias: 'Surface', color: BLUE }
    ])
  })
})

describe('rows after an edit', () => {
  test('are the same objects unless they read differently', () => {
    const { graph, theme, tokens } = themeWith(
      ['primary', 'COLOR', { ...RED }],
      ['link', 'COLOR', { aliasId: 'primary' }],
      ['gutter', 'FLOAT', 8]
    )
    const before = tokenGroups(graph, theme, tokens)
    const [primary] = tokens
    // Mutates the token rather than replacing it, which is the case a reference check would miss.
    primary.valuesByMode.base = Object.assign(primary.valuesByMode.base, BLUE)

    const [{ rows }] = keepUnchangedRows(tokenGroups(graph, theme, tokens), before)

    const [old] = before
    expect(rows[2]).toBe(old.rows[2])
    expect(rows[0].values[0].color).toEqual(BLUE)
    expect(rows[1].values[0].color).toEqual(BLUE)
    expect(old.rows[0].values[0].color).toEqual(RED)
  })

  test('follow their tokens into another group and order', () => {
    const { graph, theme, tokens } = themeWith(['a', 'FLOAT', 1], ['b', 'FLOAT', 2])
    const before = tokenGroups(graph, theme, tokens)
    tokens[0].name = 'group/a'

    const after = keepUnchangedRows(tokenGroups(graph, theme, tokens), before)

    expect(after.map(({ path, rows }) => [path, rows.length])).toEqual([
      ['', 1],
      ['group', 1]
    ])
    expect(after[0].rows[0]).toBe(before[0].rows[1])
  })
})

describe('search', () => {
  function document() {
    const theme = themeWith(
      ['primary', 'COLOR', { r: 0.23, g: 0.51, b: 0.96, a: 1 }],
      ['link', 'COLOR', { aliasId: 'primary' }],
      ['gutter', 'FLOAT', 24]
    )
    Object.assign(theme.tokens[0], {
      name: 'Brand/Primary',
      description: 'Buttons and focus rings'
    })
    return rowsOf(theme)
  }

  test.each<[string, string[]]>([
    ['brand primary', ['link', 'primary']],
    ['Brand/Primary', ['link', 'primary']],
    ['--color-brand', ['primary']],
    ['#3B82F5', ['primary']],
    ['focus rings', ['primary']],
    ['gutter', ['gutter']]
  ])('%s finds %o', (query, ids) => {
    expect([...(searchTokenIds(document(), query) ?? [])].sort()).toEqual(ids)
  })

  test('finds the CSS written in place of a number', () => {
    const { graph, theme, tokens } = themeWith(['gutter', 'FLOAT', 24], ['page', 'FLOAT', 32])
    tokens[0].expressions = { base: { css: 'clamp(1rem, 4vw, 2rem)', resolved: 24 } }
    const rows = tokenGroups(graph, theme, tokens).flatMap((group) => group.rows)
    expect([...(searchTokenIds(rows, 'clamp') ?? [])]).toEqual(['gutter'])
  })

  test('is off while nothing is typed', () => {
    expect(searchTokenIds(document(), '  ')).toBeNull()
  })
})

describe('dropping a row', () => {
  test('moves it among the visible ones', () => {
    expect(reorderedVariableIds(['a', 'b', 'c'], ['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b'])
  })

  test('leaves those a filter hides where they were', () => {
    const order = ['a', 'x', 'b', 'y', 'c']
    expect(reorderedVariableIds(order, ['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'x', 'c', 'y', 'a'])
  })
})

test('a mode without a condition is turned on by an attribute named after its collection', () => {
  const graph = new SceneGraph()
  const theme = graph.createCollection('Theme')
  const dark = graph.createMode(theme.id, 'Dark') ?? ''

  expect(modeAttributeText(theme, dark)).toBe('data-theme="dark"')
  expect(modeAttributeText(theme, 'gone')).toBe('')
})
