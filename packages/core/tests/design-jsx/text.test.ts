import { describe, expect, test } from 'bun:test'

import { drawn } from '#core-tests/helpers/drawn'

import { sceneNodeToJSX } from '@kalka/design-jsx'
import type { SceneNode } from '@kalka/scene-graph'

describe('text written back as it was read', () => {
  test.each<[string, Partial<SceneNode>]>([
    ['lineHeight={31}', { lineHeight: 31 }],
    ['letterSpacing={3}', { letterSpacing: 3 }],
    ['textDecoration="underline"', { textDecoration: 'UNDERLINE' }],
    ['textCase="upper"', { textCase: 'UPPER' }],
    ['maxLines={4}', { maxLines: 4, textTruncation: 'ENDING' }],
    ['truncate', { textTruncation: 'ENDING', maxLines: null }]
  ])('%s', async (prop, fields) => {
    const { graph, layer } = await drawn(`<Text color="#000" ${prop}>Words</Text>`)
    expect(layer).toMatchObject(fields)
    expect(sceneNodeToJSX(layer.id, graph)).toContain(` ${prop}`)
  })

  test('nothing that was not set', async () => {
    const { graph, layer } = await drawn('<Text color="#000">Words</Text>')
    expect(layer).toMatchObject({
      lineHeight: null,
      letterSpacing: 0,
      textDecoration: 'NONE',
      textCase: 'ORIGINAL',
      maxLines: null
    })
    expect(sceneNodeToJSX(layer.id, graph)).not.toMatch(
      /lineHeight|letterSpacing|textDecoration|textCase|maxLines|truncate/
    )
  })

  test('filling its parent, not the width that came to', async () => {
    const column = await drawn(
      '<Frame flex="col" w={270} p={15}><Text w="fill" color="#000">Fills a column</Text></Frame>'
    )
    const [title] = column.children
    expect(title).toMatchObject({
      layoutAlignSelf: 'STRETCH',
      textAutoResize: 'HEIGHT',
      width: 240
    })
    const titleCode = sceneNodeToJSX(title.id, column.graph)
    expect(titleCode).toContain('w="fill"')
    expect(titleCode).not.toContain('w={')

    const row = await drawn(
      '<Frame flex="row" w={270}><Text w={70}>Key</Text><Text w="fill">Value</Text></Frame>'
    )
    const value = row.children[1]
    expect([value.layoutGrow, value.width]).toEqual([1, 200])
    const valueCode = sceneNodeToJSX(value.id, row.graph)
    expect(valueCode).toContain('grow={1}')
    expect(valueCode).not.toContain(' w={')
  })
})

describe('what a text says', () => {
  test.each([
    ['<Text>Between the tags</Text>', 'Between the tags'],
    ['<Text text="As a prop" />', 'As a prop'],
    ['<Text characters="As Figma names it" />', 'As Figma names it'],
    ['<Text text="Left out">The tags win</Text>', 'The tags win']
  ])('%s', async (code, text) => {
    expect((await drawn(code)).layer.text).toBe(text)
  })
})

test('text takes the names Figma gives its properties', async () => {
  const props =
    'fontSize={27} fontFamily="Inter" fontWeight={600} fill="#0F0" textHorizontalAlignment="RIGHT" textVerticalAlignment="CENTER"'
  const { layer } = await drawn(`<Text ${props}>Total</Text>`)
  expect(layer).toMatchObject({
    fontSize: 27,
    fontFamily: 'Inter',
    fontWeight: 600,
    textAlignHorizontal: 'RIGHT',
    textAlignVertical: 'CENTER',
    fills: [{ type: 'SOLID', color: { r: 0, g: 1, b: 0 } }]
  })
  const short = await drawn('<Text size={27} weight="bold" color="#0F0">Total</Text>')
  expect(short.layer).toMatchObject({ fontSize: 27, fontWeight: 700, fills: layer.fills })
})
