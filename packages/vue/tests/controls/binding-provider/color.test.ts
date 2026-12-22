import { afterEach, describe, expect, test } from 'bun:test'

import { setStage, strikeStages } from '#vue-tests/shared/input/stage'

import { createAndBindColorVariable } from '#vue/controls/binding-provider/color'
import { prepareModeEdit } from '#vue/controls/binding-provider/mode-edit'

afterEach(strikeStages)

const TEAL = { r: 0.2, g: 0.4, b: 0.6, a: 1 }
const PINK = { r: 0.9, g: 0.1, b: 0.3, a: 0.75 }
const PATH = 'fills/0/color'

/** A teal box, and what makes a variable of its color. */
function tealBox() {
  const fills = [{ type: 'SOLID' as const, color: TEAL, opacity: 1, visible: true }]
  const s = setStage({ box: ['RECTANGLE', [0, 0, 100, 100], { fills }] })
  const target = { nodeId: s.id('box'), path: PATH }
  return {
    editor: s.editor,
    target,
    nameColor(): string {
      createAndBindColorVariable(s.editor, target, TEAL, 'Brand/accent')
      return s.layer('box').boundVariables[PATH]
    }
  }
}

describe('a variable made of the color of a fill', () => {
  test('is bound to the fill, in a collection made for it', () => {
    const { editor, nameColor } = tealBox()
    const id = nameColor()
    expect(editor.getVariable(id)).toMatchObject({ name: 'Brand/accent', type: 'COLOR' })
    expect(editor.resolveColorVariable(id)).toEqual(TEAL)
  })

  test('goes in the collection that has colors, and is edited in one mode', () => {
    const { editor, target, nameColor } = tealBox()
    const { graph } = editor
    const palette = graph.createCollection('Palette')
    graph.addMode(palette.id, 'dark', 'Dark')
    graph.createVariable('Other', 'COLOR', palette.id, TEAL)
    const id = nameColor()
    expect(editor.getCollections()).toHaveLength(1)

    const read = () => graph.resolveColorVariableForNode(target.nodeId, id)
    prepareModeEdit(editor, id, target, read)?.set(PINK)
    expect(editor.getVariable(id)?.valuesByMode).toEqual({
      [palette.defaultModeId]: PINK,
      dark: TEAL
    })
  })
})
