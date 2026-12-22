import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { loadInter } from '#core-tests/helpers/text'
import type { CanvasKit } from 'canvaskit-wasm'

import { createEditor } from '@kalka/core/editor'
import type { SceneNode, StyleRun } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas'

/** A paragraph of lines 20 high and characters 10 wide, that fails once it is deleted. */
function paragraphOf({ text }: SceneNode) {
  let deleted = false
  const measure = (value: number) => () => {
    if (deleted) throw new Error('The paragraph is gone')
    return value
  }
  const lines = text.split('\n')
  return {
    getHeight: measure(lines.length * 20),
    getLongestLine: measure(Math.max(...lines.map(({ length }) => length)) * 10),
    delete: () => {
      deleted = true
    }
  }
}

/** An editor on a canvas, where text is typed as a person would. */
function setup() {
  const editor = createEditor()
  const canvas = {
    fontGeneration: 1,
    buildParagraph: paragraphOf,
    invalidateNodePicture: () => undefined,
    invalidateVectorPath: () => undefined
  }
  editor.setCanvasKit({} as CanvasKit, canvas as object as SkiaRenderer)
  const { graph } = editor
  const page = editor.state.currentPageId

  /** Types at the end of a layer, or over all it says, showing it in the document at each step. */
  function type(layer: SceneNode, ...steps: string[]) {
    editor.startTextEditing(layer.id)
    const caret = expectDefined(editor.textEditor)
    for (const step of steps) {
      if (step === 'delete all') {
        caret.selectAll()
        caret.backspace(layer)
      } else caret.insert(step, layer)
      editor.updateTextEditNode(layer.id, { text: expectDefined(caret.state).text })
    }
    editor.commitTextEdit()
  }

  /** What `read` gives now, after an undo, and after a redo. */
  function throughUndo<T>(read: () => T): [now: T, undone: T, redone: T] {
    const now = structuredClone(read())
    editor.undoAction()
    const undone = structuredClone(read())
    editor.redoAction()
    return [now, undone, structuredClone(read())]
  }

  const label = graph.createNode('TEXT', page, { text: 'Hello', width: 100, height: 20 })
  return { editor, graph, page, label, type, throughUndo }
}

const bold = (length: number): StyleRun => ({ start: 0, length, style: { fontWeight: 700 } })

describe('typing in a text layer', () => {
  test('is one undo step, however many letters were typed', () => {
    const { editor, label, type, throughUndo } = setup()
    type(label, ' Beautiful', ' World')

    expect(editor.undo.undoLabel).toBe('Edit text')
    expect(editor.undo.peekUndo(1)).toBeUndefined()
    expect(throughUndo(() => label.text)).toEqual([
      'Hello Beautiful World',
      'Hello',
      'Hello Beautiful World'
    ])
  })

  test('twice is two undo steps', () => {
    const { editor, label, type } = setup()
    type(label, '!')
    type(label, '?')

    editor.undoAction()
    expect(label.text).toBe('Hello!')
    editor.undoAction()
    expect(label.text).toBe('Hello')
  })

  test('with nothing typed, records nothing and keeps the shapes of its letters', () => {
    const { editor, graph, label } = setup()
    const letters = [{ commandsBlob: Uint8Array.of(0), x: 0, y: 10, fontSize: 14 }]
    graph.updateNode(label.id, { derivedTextGlyphs: letters })

    editor.startTextEditing(label.id)
    editor.commitTextEdit()
    expect(editor.undo.canUndo).toBe(false)
    expect(label.derivedTextGlyphs).toBe(letters)
  })

  test('undoes the styles set meanwhile, with the text or alone', () => {
    const { editor, graph, label, throughUndo } = setup()
    graph.updateNode(label.id, { styleRuns: [bold(5)] })
    const mixed = [bold(5), { start: 5, length: 6, style: { fontWeight: 400 } }]

    editor.startTextEditing(label.id)
    editor.textEditor?.insert(' World', label)
    editor.updateTextEditNode(label.id, { text: 'Hello World', styleRuns: mixed })
    editor.commitTextEdit()
    expect(throughUndo(() => [label.text, label.styleRuns])).toEqual([
      ['Hello World', mixed],
      ['Hello', [bold(5)]],
      ['Hello World', mixed]
    ])

    editor.startTextEditing(label.id)
    editor.updateTextEditNode(label.id, { styleRuns: [bold(11)] })
    editor.commitTextEdit()
    expect(throughUndo(() => label.styleRuns)).toEqual([[bold(11)], mixed, [bold(11)]])
  })

  test.each([
    ['NONE', [100, 18]],
    ['HEIGHT', [100, 40]],
    ['WIDTH_AND_HEIGHT', [110, 40]]
  ] as const)('sizes a box that grows as %s after its text', (textAutoResize, size) => {
    const { graph, label, type, throughUndo } = setup()
    graph.updateNode(label.id, { textAutoResize, height: 18 })
    type(label, '\nBig World!!')

    expect(throughUndo(() => [label.width, label.height])).toEqual([
      [...size],
      [100, 18],
      [...size]
    ])
  })
})

describe('typing in an instance', () => {
  function withInstance() {
    const canvas = setup()
    const { graph, page } = canvas
    const card = graph.createNode('COMPONENT', page)
    graph.createNode('TEXT', card.id, { text: 'Confidential' })
    const instance = expectDefined(graph.createInstance(card.id, page))
    const [label] = graph.getChildren(instance.id)
    return { ...canvas, card, label }
  }

  test('changes that instance alone, even to no text at all', () => {
    const { editor, graph, card, label, type } = withInstance()
    type(label, 'delete all')
    const textAfterSync = () => {
      graph.syncInstances(card.id)
      return graph.getNode(label.id)?.text
    }

    expect(textAfterSync()).toBe('')
    expect(graph.getChildren(card.id)[0].text).toBe('Confidential')
    editor.undoAction()
    expect(textAfterSync()).toBe('Confidential')
    editor.redoAction()
    expect(textAfterSync()).toBe('')
  })

  test('leaves the text to the component when only styles changed', () => {
    const { editor, graph, card, label } = withInstance()
    editor.startTextEditing(label.id)
    editor.updateTextEditNode(label.id, { styleRuns: [bold(12)] })
    editor.commitTextEdit()

    graph.updateNode(graph.getChildren(card.id)[0].id, { text: 'Public' })
    graph.syncInstances(card.id)
    expect(graph.getNode(label.id)?.text).toBe('Public')
  })
})

describe('typing in text that a property sets', () => {
  /** A button whose label and caption both show its property Label. */
  function withButton() {
    const canvas = setup()
    const { graph, page } = canvas
    const button = graph.createNode('COMPONENT', page, {
      componentPropertyDefinitions: [
        { id: 'label', name: 'Label', type: 'TEXT', defaultValue: 'Buy' }
      ]
    })
    for (const name of ['Label', 'Caption'])
      graph.createNode('TEXT', button.id, {
        name,
        text: 'Buy',
        componentPropertyReferences: [{ propertyId: 'label', field: 'TEXT' }]
      })
    const texts = (id: string) => graph.getChildren(id).map(({ text }) => text)
    const defaultText = () => button.componentPropertyDefinitions[0].defaultValue
    return { ...canvas, button, texts, defaultText }
  }

  test('in the component, changes what every layer of the property shows', () => {
    const { editor, graph, button, type, throughUndo, texts, defaultText } = withButton()
    type(graph.getChildren(button.id)[0], ' now')

    expect(throughUndo(() => [defaultText(), ...texts(button.id)])).toEqual([
      ['Buy now', 'Buy now', 'Buy now'],
      ['Buy', 'Buy', 'Buy'],
      ['Buy now', 'Buy now', 'Buy now']
    ])
    editor.undoAction()
    expect(editor.undo.canUndo).toBe(false)
  })

  test('in an instance, sets the property of that instance', () => {
    const { graph, page, button, type, throughUndo, texts, defaultText } = withButton()
    const instance = expectDefined(graph.createInstance(button.id, page))
    type(graph.getChildren(instance.id)[0], ' later')

    expect(
      throughUndo(() => [instance.componentPropertyAssignments, ...texts(instance.id)])
    ).toEqual([
      [{ label: 'Buy later' }, 'Buy later', 'Buy later'],
      [{}, 'Buy', 'Buy'],
      [{ label: 'Buy later' }, 'Buy later', 'Buy later']
    ])
    expect(defaultText()).toBe('Buy')
  })
})

describe('typing on a path', () => {
  /** Two letters on a straight line of 200. */
  function onPath(fontFamily = 'Inter'): Partial<SceneNode> {
    const still = { x: 0, y: 0 }
    return {
      text: 'AB',
      fontFamily,
      fontSize: 20,
      width: 200,
      height: 40,
      textPathBox: { x: 0, y: 0, width: 200, height: 40 },
      textPathData: {
        network: {
          vertices: [
            { x: 0, y: 20 },
            { x: 200, y: 20 }
          ],
          segments: [{ start: 0, end: 1, tangentStart: still, tangentEnd: still }],
          regions: []
        },
        normalizedSize: { x: 200, y: 40 },
        tValue: 0,
        forward: true
      },
      derivedTextGlyphs: [20, 40].map((x) => ({
        commandsBlob: Uint8Array.of(0),
        x,
        y: 20,
        fontSize: 20,
        rotation: 0
      }))
    }
  }

  test('sets the letters along the path as they are typed', async () => {
    await loadInter()
    const { editor, graph, label, throughUndo } = setup()
    graph.updateNode(label.id, onPath())
    const places = () => label.derivedTextGlyphs?.map(({ x }) => x)

    editor.startTextEditing(label.id)
    editor.textEditor?.insert('C', label)
    editor.updateTextEditNode(label.id, { text: 'ABC' })
    const typed = expectDefined(places())
    expect(typed).toHaveLength(3)
    expect(typed).toEqual(typed.toSorted((a, b) => a - b))

    editor.commitTextEdit()
    const committed = places()
    expect(committed).toHaveLength(3)
    expect(throughUndo(() => [label.text, places()])).toEqual([
      ['ABC', committed],
      ['AB', [20, 40]],
      ['ABC', committed]
    ])
  })

  test('to no text removes the layer, and undoing brings it back on its path', async () => {
    await loadInter()
    const { graph, label, type, throughUndo } = setup()
    graph.updateNode(label.id, onPath())
    type(label, 'delete all')

    const { textPathData } = onPath()
    const layer = () => graph.getNode(label.id)
    expect(throughUndo(() => [layer()?.text, layer()?.textPathData])).toEqual([
      [undefined, undefined],
      ['AB', textPathData],
      [undefined, undefined]
    ])
  })

  test('needs the font of the text, which other text does not', async () => {
    await loadInter()
    const { editor, graph, page, label } = setup()
    const known = graph.createNode('TEXT', page, onPath())
    const unknown = graph.createNode('TEXT', page, onPath('No Such Font'))
    graph.updateNode(label.id, { fontFamily: 'No Such Font' })
    const edited = ({ id }: SceneNode) => {
      editor.startTextEditing(id)
      return editor.state.editingTextId
    }

    expect(edited(known)).toBe(known.id)
    expect(edited(unknown)).toBeNull()
    expect(edited(label)).toBe(label.id)
  })
})
