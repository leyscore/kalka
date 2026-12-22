import { afterEach, expect, test } from 'bun:test'

import { panelOf } from '#vue-tests/controls/selection'
import { setStage, strikeStages } from '#vue-tests/shared/input/stage'
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import { createTypographyActions } from '#vue/controls/typography/actions'

afterEach(strikeStages)

function panel(props: Partial<SceneNode>) {
  const s = setStage({ text: ['TEXT', [0, 0, 100, 20], { textStyleId: '1:20', ...props }] })
  const { editor } = s
  const actions = createTypographyActions({
    editor,
    node: panelOf(editor, s.id('text')).node,
    currentWeightLabel: computed(() => 'Regular'),
    activeFormatting: computed(() => []),
    options: {}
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
