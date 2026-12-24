import { describe, expect, test } from 'bun:test'

import { box, component, doAndUndo, frame, oval, stage } from '#core-tests/helpers/stage'

describe('what is selected together', () => {
  const nested = () => stage([frame('Frame', {}, box('Child')), box('Other')])

  // In Figma desktop 126, selecting a layer lets go of those around it and in it.
  test('of nested layers, the outermost', () => {
    const { select, selected } = nested()
    select('Child', 'Frame')
    expect(selected()).toEqual(['Frame'])
  })

  test('of nested layers added one by one, the last', () => {
    const { editor, id, select, selected } = nested()
    select('Frame', 'Other')
    const steps = ['Child', 'Frame', 'Frame'].map((name) => {
      editor.select([id(name)], true)
      return selected()
    })
    expect(steps).toEqual([['Other', 'Child'], ['Other', 'Frame'], ['Other']])
  })

  test('the inverse is the other layers of the page, not what is inside them', () => {
    const { editor, select, selected } = nested()
    select('Other')
    editor.selectInverse()
    expect(selected()).toEqual(['Frame'])
  })
})

describe('renaming the selection', () => {
  const rename = (names: string[], [match, replacement, startNumber = 1]: Rename) => {
    const { editor, ids, each, select } = stage(names.map((name) => box(name)))
    select(...names)
    editor.renameSelected({ match, replacement, startNumber })
    const renamed = editor.graph.getChildren(editor.state.currentPageId).map(({ name }) => name)
    return { editor, ids, each, renamed }
  }
  type Rename = [match: string, replacement: string, startNumber?: number]

  test.each<[string, Rename, string[]]>([
    ['one name for all', ['', 'Icon'], ['Icon', 'Icon']],
    ['the part that matches', ['^Icon/', 'Image/'], ['Image/Home', 'Image/Search']],
    [
      'numbers going up, and the name so far',
      ['', '$nn $&', 7],
      ['07 Icon/Home', '08 Icon/Search']
    ],
    ['numbers going down', ['', '$NN $&', 7], ['08 Icon/Home', '07 Icon/Search']]
  ])('gives %s', (_what, how, names) => {
    expect(rename(['Icon/Home', 'Icon/Search'], how).renamed).toEqual(names)
  })

  test('is undone for every layer at once', () => {
    const { editor, each, select } = stage([box('First'), oval('Second')])
    select('First', 'Second')
    const names = () => each('name', 'First', 'Second')
    const how = { match: '', replacement: 'Shared', startNumber: 1 }
    expect(doAndUndo(editor, names, () => editor.renameSelected(how))).toEqual(['Shared', 'Shared'])
  })

  test('changes nothing for a pattern that cannot be read, and says so beforehand', () => {
    const { editor, renamed } = rename(['Home'], ['[', 'Icon'])
    const how = { match: '[', replacement: 'Icon', startNumber: 1 }
    expect(editor.previewRenameSelected(how).error).toBe('invalid-pattern')
    expect(renamed).toEqual(['Home'])
    expect(editor.undo.canUndo).toBe(false)
  })

  test('to nothing gives back the name of the kind of layer', () => {
    const { editor, select, layer } = stage([
      component('Custom'),
      { ...box('Set'), type: 'COMPONENT_SET' }
    ])
    select('Custom', 'Set')
    editor.renameSelected({ match: '', replacement: '', startNumber: 1 })
    expect([layer('Custom').name, layer('Set').name]).toEqual(['Component', 'Component set'])
  })
})
