import { afterEach, describe, expect, test } from 'bun:test'

import { panelOf } from '#vue-tests/controls/selection'
import { setStage, strikeStages } from '#vue-tests/shared/input/stage'
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import { createTypographyActions } from '#vue/controls/typography/actions'
import type { UseTypographyOptions } from '#vue/controls/typography/use'

afterEach(strikeStages)

function panel(props: Partial<SceneNode>, options: UseTypographyOptions = {}) {
  const s = setStage({ text: ['TEXT', [0, 0, 100, 20], { textStyleId: '1:20', ...props }] })
  const { editor } = s
  const actions = createTypographyActions({
    editor,
    node: panelOf(editor, s.id('text')).node,
    currentWeightLabel: computed(() => 'Regular'),
    activeFormatting: computed(() => []),
    options
  })
  return { editor, actions, text: () => s.layer('text') }
}

test('a limit of lines keeps the text style, and undoing it leaves none', () => {
  const { editor, actions, text } = panel({ maxLines: null })
  actions.updateProp('maxLines', 3)
  actions.commitProp('maxLines', 3, 1)
  expect(text()).toMatchObject({ maxLines: 3, textStyleId: '1:20' })
  editor.undoAction()
  expect(text()).toMatchObject({ maxLines: null, textStyleId: '1:20' })
})

test('a feature of the font lets go of the text style, and one undo takes both back', () => {
  const kerning = { tag: 'kern', enabled: true }
  const { editor, actions, text } = panel({ fontFeatures: [kerning] })
  actions.setFontFeature('LIGA', false)
  expect(text()).toMatchObject({
    fontFeatures: [kerning, { tag: 'LIGA', enabled: false }],
    textStyleId: null
  })
  editor.undoAction()
  expect(text()).toMatchObject({ fontFeatures: [kerning], textStyleId: '1:20' })
})

describe('a font chosen while another is on its way', () => {
  /** A panel whose fonts load when they are told to. */
  function waiting() {
    const faces = new Map<string, () => void>()
    const load = (family: string, style: string) => {
      const { promise, resolve } = Promise.withResolvers<undefined>()
      faces.set(`${family} ${style}`, () => resolve(undefined))
      return promise
    }
    const loaded = (face: string) => faces.get(face)?.()
    return { loaded, ...panel({ fontFamily: 'Inter' }, { fontLoader: { load } }) }
  }

  test('stays when the first one comes after it', async () => {
    const { editor, actions, loaded, text } = waiting()
    const slow = actions.setFamily('Lobster')
    const last = actions.setFamily('Zeyada')
    loaded('Zeyada Regular')
    await last
    loaded('Lobster Regular')
    await slow
    expect(text().fontFamily).toBe('Zeyada')
    editor.undoAction()
    expect(text().fontFamily).toBe('Inter')
  })

  test('leaves alone a weight chosen meanwhile', async () => {
    const { actions, loaded, text } = waiting()
    const family = actions.setFamily('Lobster')
    const weight = actions.setWeight(700)
    loaded('Inter Bold')
    await weight
    loaded('Lobster Regular')
    await family
    expect(text()).toMatchObject({ fontFamily: 'Lobster', fontWeight: 700 })
  })
})
