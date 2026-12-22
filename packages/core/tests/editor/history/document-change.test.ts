import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { box, frame, stage, words } from '#core-tests/helpers/stage'
import { addVariables } from '#core-tests/helpers/variables'

import { graphFromDocumentChange, isEmptyDocumentChange } from '@kalka/core/editor'
import type { SceneGraph } from '@kalka/scene-graph'

/** A page with a card and another frame, and a second page with one frame. */
function document() {
  const drawn = stage([
    frame('Card', { width: 200, height: 120 }, words('Title', { text: 'Hello' }), box('Badge')),
    frame('Other', { x: 400 })
  ])
  const { editor, page, id } = drawn
  const { graph } = editor
  const second = graph.addPage('Second').id
  const note = graph.createNode('FRAME', second, { name: 'Note' }).id
  addVariables(editor, 'Colours', ['Day'], { Brand: [{ r: 1, g: 0, b: 0, a: 1 }], Fade: [0.5] })

  const all = () =>
    structuredClone({
      root: graph.getNode(graph.rootId),
      pages: graph.getPages().map(({ id: each }) => [each, editor.snapshotPage(each)] as const),
      variables: graph.variables,
      collections: graph.variableCollections
    })
  const record = (edit: () => void) => {
    const finish = editor.captureDocumentChange(page)
    edit()
    return finish()
  }
  return { ...drawn, graph, second, note, all, record, add: graph.createNode.bind(graph), of: id }
}
type Document = ReturnType<typeof document>

describe('a change to the document is taken back and made again exactly', () => {
  const edits: [string, ...((on: Document) => void)[]][] = [
    [
      'to what layers say and hold',
      ({ graph, of, add }) => {
        graph.updateNode(of('Title'), { text: 'Changed', x: 12 })
        graph.deleteNode(of('Badge'))
        add('TEXT', add('FRAME', of('Card'), { name: 'Added' }).id, { text: 'New' })
      }
    ],
    [
      'to several artboards at once',
      ({ graph, page, of, add }) => {
        add('TEXT', add('FRAME', page, { name: 'Screen' }).id, { text: 'New' })
        graph.reparentNode(of('Badge'), of('Other'))
        graph.updateNode(of('Title'), { text: 'Changed' })
        graph.deleteNode(of('Card'))
      }
    ],
    [
      'to the order of layers and where they are',
      ({ graph, page, of }) => {
        graph.insertChildAt(of('Title'), of('Other'), 0)
        graph.reorderChild(of('Other'), page, 0)
      }
    ],
    [
      'to which of two layers holds the other',
      ({ graph, of }) => graph.reparentNode(of('Other'), of('Card')),
      ({ graph, page, of }) => {
        graph.reparentNode(of('Card'), page)
        graph.reparentNode(of('Other'), page)
        graph.reparentNode(of('Card'), of('Other'))
      }
    ],
    [
      'that puts layers in a new one',
      ({ graph, page, of, add }) => {
        const wrapper = add('FRAME', page, { name: 'Wrapper' }).id
        for (const name of ['Card', 'Other']) graph.reparentNode(of(name), wrapper)
      }
    ],
    [
      'that moves a layer to another page',
      ({ graph, second, of }) => graph.reparentNode(of('Card'), second)
    ],
    [
      'to the pages',
      ({ graph, page }) => {
        graph.addPage('Added')
        graph.updateNode(page, { name: 'Renamed' })
        graph.insertChildAt(page, graph.rootId, 1)
      },
      ({ graph, second }) => graph.deleteNode(second)
    ],
    [
      'to variables, collections and what is bound to them',
      ({ graph, of }) => {
        graph.createVariable('New', 'FLOAT', 'Colours', 1)
        expectDefined(graph.variables.get('Brand')).name = 'Primary'
        graph.bindVariable(of('Title'), 'opacity', 'Fade')
      },
      ({ graph }) => graph.removeVariable('Brand'),
      ({ graph }) => graph.removeCollection('Colours')
    ]
  ]
  test.each(edits)('%s', (_, ...steps) => {
    const on = document()
    const made = steps.map((step) => {
      const before = on.all()
      const change = on.record(() => step(on))
      const after = on.all()
      expect(after).not.toEqual(before)
      return { before, change, after }
    })
    for (const { before, change } of made.toReversed()) {
      on.editor.restoreDocumentChange(change, 'before')
      expect(on.all()).toEqual(before)
    }
    for (const { change, after } of made) {
      on.editor.restoreDocumentChange(change, 'after')
      expect(on.all()).toEqual(after)
    }
  })
})

describe('what a change notes', () => {
  test('is the layers it touched, and of those the fields that changed', () => {
    const { editor, graph, of, record, add } = document()
    const [title, badge] = [graph.getNode(of('Title')), graph.getNode(of('Badge'))]
    const change = record(() => {
      graph.updateNode(of('Title'), { text: 'Changed' })
      add('RECTANGLE', of('Other'), { name: 'New' })
    })
    expect(change).toMatchObject({
      updated: [
        {
          id: of('Title'),
          fields: { after: { values: { text: 'Changed' } } },
          // That the field was edited, and not the rest of what is known of the layer's source.
          source: { after: { values: { editedFields: ['text'] } } },
          fig: null
        }
      ],
      created: [{ name: 'New' }],
      deleted: []
    })
    expect(Object.keys(change.updated[0].fields?.after.values ?? {})).toEqual(['text'])
    expect(Object.keys(change.updated[0].source?.after.values ?? {})).toEqual(['editedFields'])
    expect(change.children.after.map(({ id }) => id)).toEqual([of('Other')])

    // The layers are edited back, and not replaced.
    editor.restoreDocumentChange(change, 'before')
    expect(graph.getNode(of('Title'))).toBe(expectDefined(title))
    expect(graph.getNode(of('Badge'))).toBe(expectDefined(badge))
  })

  test('is a deleted frame with all it held, and nothing of the frames beside it', () => {
    const { graph, of, record } = document()
    const change = record(() => {
      graph.reparentNode(of('Badge'), of('Other'))
      graph.deleteNode(of('Card'))
    })
    expect(change.deleted.map(({ name }) => name).toSorted()).toEqual(['Card', 'Title'])
    expect(change.updated.map(({ id }) => id)).toEqual([of('Badge')])
  })

  test('is a new layer as it ended up, wherever it was made', () => {
    const { graph, page, second, record, add } = document()
    const change = record(() => {
      const { id } = add('FRAME', second, { name: 'New' })
      graph.updateNode(id, { name: 'Renamed' })
      graph.reparentNode(id, page)
    })
    expect(change.created).toMatchObject([{ name: 'Renamed', parentId: page }])
    expect(change.updated).toEqual([])
  })

  test('is the page it was made on, even if another one was open', () => {
    const { graph, second, note, record } = document()
    const change = record(() => graph.updateNode(note, { name: 'Changed' }))
    expect(change.pageIds).toEqual([second])
  })

  test('is nothing when nothing changed', () => {
    const { record } = document()
    expect(isEmptyDocumentChange(record(() => undefined))).toBe(true)
  })

  // Nothing the editor does puts a layer inside itself; a damaged file can.
  test('is found even when layers hold each other in a circle', () => {
    const { graph, of, record } = document()
    graph.setNodeFieldsRaw(of('Card'), { parentId: of('Title') })
    const change = record(() => graph.updateNode(of('Title'), { text: 'Changed' }))
    expect(isEmptyDocumentChange(change)).toBe(false)
  })
})

describe('both sides of a change are drawn from documents of their own', () => {
  type Seen = (graph: SceneGraph, on: Document) => unknown
  const cases: [string, (on: Document) => void, Seen, before: unknown, after: unknown][] = [
    [
      'for an edited layer',
      ({ graph, of }) => graph.updateNode(of('Title'), { text: 'Changed' }),
      (graph, { of }) => graph.getNode(of('Title'))?.text,
      'Hello',
      'Changed'
    ],
    [
      'for a deleted layer',
      ({ graph, of }) => graph.deleteNode(of('Badge')),
      (graph, { of }) => graph.getNode(of('Badge'))?.name,
      'Badge',
      undefined
    ],
    [
      'for a layer that went to another page',
      ({ graph, of, second }) => graph.reparentNode(of('Card'), second),
      (graph, { page }) => graph.getChildren(page).map(({ name }) => name),
      ['Card', 'Other'],
      ['Other']
    ],
    [
      'for the page itself, removed',
      ({ graph, page }) => graph.deleteNode(page),
      (graph, { page }) => graph.getNode(page)?.childIds.length,
      2,
      undefined
    ]
  ]
  test.each(cases)('%s', (_, edit, look, before, after) => {
    const on = document()
    const change = on.record(() => edit(on))
    const now = on.all()
    const side = (which: 'before' | 'after') =>
      look(expectDefined(graphFromDocumentChange(on.graph, change, which), which), on)
    expect(side('before')).toEqual(before)
    expect(side('after')).toEqual(after)
    expect(on.all()).toEqual(now)
  })
})
