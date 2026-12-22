import { expect, test } from 'bun:test'

import { box, component, frame, group, section, stage } from '#core-tests/helpers/stage'

import { resolvePasteTarget } from '@kalka/core/editor'

const PAGE = 'the page'
const cases: [string, selected: string[], entered: string | null, into: string][] = [
  ['nothing', [], null, PAGE],
  ['two layers', ['Loose', 'Frame'], null, PAGE],
  ['a frame', ['Frame'], null, 'Frame'],
  ['a group', ['Group'], null, 'Group'],
  ['a section', ['Section'], null, 'Section'],
  ['a component', ['Component'], null, 'Component'],
  ['a shape in a frame', ['Inside'], null, 'Frame'],
  ['a shape on the page', ['Loose'], null, PAGE],
  ['nothing, inside a frame', [], 'Frame', 'Frame'],
  ['another frame, inside a frame', ['Group'], 'Frame', 'Frame']
]

test.each(cases)(
  'with %s selected (%p, in %p), a paste goes into %s',
  (_, chosen, entered, into) => {
    const { editor, page, id, select } = stage([
      frame('Frame', {}, box('Inside')),
      group('Group'),
      section('Section'),
      component('Component'),
      box('Loose')
    ])
    select(...chosen)
    editor.state.enteredContainerId = entered && id(entered)
    expect(resolvePasteTarget(editor)).toBe(into === PAGE ? page : id(into))
  }
)
