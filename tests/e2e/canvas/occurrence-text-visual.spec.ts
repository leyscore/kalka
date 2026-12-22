import { expect, test } from '@playwright/test'

import { interpretInstance } from '@kalka/fig/instance-overrides'
import { nodeChangeToProps } from '@kalka/fig/node-change'
import type { NodeChange } from '@kalka/kiwi/fig/codec'

import saved from '#tests/fixtures/styled-saved-glyphs.json' with { type: 'json' }
import { solidPaint } from '#tests/helpers/editor/paint'
import { expectPicture } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor('/?test&no-chrome&no-rulers')

const guid = (localID: number) => ({ sessionID: 1, localID })
const [COMPONENT, LABEL, INSTANCE] = [1, 2, 3].map(guid)

/** A component that says "office affine", letters saved, and an instance that says "Toolbars". */
function records(): NodeChange[] {
  const letters = saved.derivedTextGlyphs
  const glyphs = letters.map(({ x, y, fontSize, firstCharacter }, index) => {
    const next = letters.at(index + 1)?.x ?? x
    return { commandsBlob: index, position: { x, y }, fontSize, firstCharacter, advance: next - x }
  })
  const label: NodeChange = {
    guid: LABEL,
    type: 'TEXT',
    parentIndex: { guid: COMPONENT, position: '!' },
    size: { x: 450, y: 60 },
    fontName: { family: 'Inter', style: 'Regular' },
    fontSize: 40,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textData: { characters: saved.text },
    derivedTextData: { glyphs }
  }
  const said = { guidPath: { guids: [LABEL] }, textData: { characters: 'Toolbars' } }
  const instance = {
    guid: INSTANCE,
    type: 'INSTANCE',
    symbolData: { symbolID: COMPONENT, symbolOverrides: [said] }
  } as NodeChange
  return [{ guid: COMPONENT, type: 'SYMBOL' }, label, instance]
}

test('an instance with words of its own does not keep the letters of its component', async () => {
  const [label] = interpretInstance(records(), '1:3').children
  const shapes = saved.derivedTextGlyphs.map((glyph) => new Uint8Array(glyph.commandsBlob))
  const { nodeType, ...fields } = nodeChangeToProps(label.properties, shapes)
  expect(nodeType).toBe('TEXT')
  expect(fields.derivedTextGlyphs).toEqual([])

  const ink = [solidPaint(0.1, 0.1, 0.1)]
  await editor.arrange([{ ...fields, type: 'TEXT', name: 'Label', x: 80, y: 100, fills: ink }])
  await expectPicture(editor, 'occurrence-text-override')
})
