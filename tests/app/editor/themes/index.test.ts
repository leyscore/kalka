import { describe, expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { parseColor } from '@kalka/scene-graph/color'

import {
  createFirstTheme,
  createTheme,
  mirrorLightness,
  themeCollections,
  themeColors
} from '@/app/editor/themes'

const WHITE = parseColor('#ffffff')
const INK = parseColor('#18181b')

function lightness({ r, g, b }: { r: number; g: number; b: number }) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('themes', () => {
  test('a dark color mirrors the lightness and keeps opacity', () => {
    expect(lightness(mirrorLightness(WHITE))).toBeLessThan(0.1)
    expect(lightness(mirrorLightness(INK))).toBeGreaterThan(0.7)
    expect(mirrorLightness({ ...WHITE, a: 0.4 }).a).toBe(0.4)
  })

  test('a brand color keeps its hue and is not darkened', () => {
    const orange = parseColor('#f97316')
    const dark = mirrorLightness(orange)
    expect(dark.r).toBeGreaterThan(0.9)
    expect(lightness(dark)).toBeGreaterThanOrEqual(lightness(orange) - 0.01)
  })

  test('the first theme makes a collection with a light and a dark mode in one undo step', () => {
    const editor = createEditor()
    const id = createFirstTheme(editor, 'Light', 'Dark', [
      { name: 'Background', color: WHITE },
      { name: 'Text', color: INK }
    ])
    const [collection] = themeCollections(editor)
    expect(collection.id).toBe(id)
    expect(collection.modes.map((mode) => mode.name)).toEqual(['Light', 'Dark'])
    expect(editor.graph.getActiveModeId(id)).toBe(collection.defaultModeId)
    const dark = themeColors(editor, collection, collection.modes[1].modeId)
    expect(lightness(dark[0].color)).toBeLessThan(0.1)

    editor.undo.undo()
    expect(themeCollections(editor)).toEqual([])
  })

  test('a new theme sets each named color and is shown', () => {
    const editor = createEditor()
    const id = createFirstTheme(editor, 'Light', 'Dark', [{ name: 'Primary', color: WHITE }])
    const collection = themeCollections(editor)[0]
    const [primary] = themeColors(editor, collection, collection.defaultModeId)
    const red = parseColor('#ff0000')

    const modeId = createTheme(editor, id, 'Brand', [{ ...primary, color: red }])
    expect(modeId).not.toBeNull()
    expect(editor.graph.getActiveModeId(id)).toBe(modeId ?? '')
    expect(themeColors(editor, collection, modeId ?? '')[0].color).toEqual(red)

    editor.undo.undo()
    expect(editor.getCollection(id)?.modes.map((mode) => mode.name)).toEqual(['Light', 'Dark'])
  })
})
