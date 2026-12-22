import { describe, expect, test } from 'bun:test'

import { frame, oval, stage, words } from '#core-tests/helpers/stage'
import { addVariables } from '#core-tests/helpers/variables'

import type { Editor } from '@kalka/core/editor'
import { setInstanceOverride, type SceneNode } from '@kalka/scene-graph'

const GREY = { r: 0.5, g: 0.5, b: 0.5, a: 1 }
const RED = { r: 1, g: 0, b: 0, a: 1 }
const paint = { type: 'SOLID', color: RED, visible: true, opacity: 1 } as const

describe('binding the colours of a layer', () => {
  function dot() {
    const { editor, id, layer } = stage([oval('Dot', { fills: [paint, paint] })])
    addVariables(editor, 'Colours', ['day'], { Stone: [GREY], Slate: [GREY] })
    return {
      editor,
      bind: (field: string, to: string) => editor.bindVariable(id('Dot'), field, to),
      unbind: (field: string) => editor.unbindVariable(id('Dot'), field),
      bound: () => layer('Dot').boundVariables
    }
  }

  test('undo goes back to the variable there was, and leaves the other colours bound', () => {
    const { editor, bind, bound } = dot()
    bind('fills/1/color', 'Stone')
    bind('fills/0/color', 'Stone')
    bind('fills/0/color', 'Slate')
    expect(bound()).toEqual({ 'fills/0/color': 'Slate', 'fills/1/color': 'Stone' })
    editor.undoAction()
    expect(bound()).toEqual({ 'fills/0/color': 'Stone', 'fills/1/color': 'Stone' })
    editor.undoAction()
    expect(bound()).toEqual({ 'fills/1/color': 'Stone' })
  })

  // Another person can delete the variable, which this history knows nothing of.
  type Way = [what: string, steps: ('bind' | 'unbind' | 'undo')[], last: 'undo' | 'redo']
  const ways: Way[] = [
    ['undoing a binding', ['bind'], 'undo'],
    ['redoing a binding', ['bind', 'undo'], 'redo'],
    ['undoing the end of a binding', ['bind', 'unbind'], 'undo'],
    ['redoing the end of a binding', ['bind', 'unbind', 'undo'], 'redo']
  ]
  test.each(ways)('%s to a variable that is gone binds nothing', (_, steps, last) => {
    const { editor, bind, unbind, bound } = dot()
    const field = 'fills/0/color'
    for (const step of steps) {
      if (step === 'bind') bind(field, 'Stone')
      else if (step === 'unbind') unbind(field)
      else editor.undoAction()
    }
    editor.graph.removeVariable('Stone')
    editor.undo[last]()
    expect(bound()).toEqual({})
  })
})

describe('a layer takes its text and visibility from variables', () => {
  const bound = { text: 'Save', boundVariables: { text: 'Label', visible: 'Shown' } }
  const addCopy = (editor: Editor) =>
    addVariables(editor, 'Copy', ['English', 'French'], {
      Label: ['Save', 'Enregistrer'],
      Shown: [true, false]
    })
  const read = ({ text, visible }: SceneNode) => [text, visible]

  test('as their values change and change back', () => {
    const { editor, layer } = stage([words('Button', bound)])
    addCopy(editor)
    editor.updateVariableValue('Label', 'English', 'Save changes')
    expect(read(layer('Button'))).toEqual(['Save changes', true])
    editor.undoAction()
    expect(read(layer('Button'))).toEqual(['Save', true])
  })

  test('in the mode the document shows', () => {
    const { editor, layer } = stage([words('Button', bound)])
    addCopy(editor)
    editor.setActiveMode('Copy', 'French')
    expect(read(layer('Button'))).toEqual(['Enregistrer', false])
  })

  test('in the mode set on it', () => {
    const { editor, id, layer } = stage([words('Button', bound), words('Other', bound)])
    addCopy(editor)
    editor.updateNodeWithUndo(id('Button'), { variableModes: { Copy: 'French' } }, 'Set mode')
    expect(layer('Button').text).toBe('Enregistrer')
    expect(layer('Other').text).toBe('Save')
  })

  test('unless its instance has its own', () => {
    const { editor, page, id } = stage([])
    addCopy(editor)
    const button = editor.graph.createNode('COMPONENT', page)
    editor.graph.createNode('TEXT', button.id, bound)
    const placed = editor.graph.createInstance(button.id, page)
    const [label] = editor.graph.getChildren(placed?.id ?? id('Button'))
    if (!placed) throw new Error('the component was not placed')

    // What typing in the layer does.
    setInstanceOverride(placed.instanceOverrides, placed.id, label.id, 'text', 'Keep')
    editor.graph.updateNode(label.id, { text: 'Keep' })
    editor.toggleNodeVisibility(label.id)

    editor.updateVariableValue('Label', 'English', 'Save changes')
    editor.updateVariableValue('Shown', 'English', true)
    expect(read(label)).toEqual(['Keep', false])
  })
})

// Files can hold a layer whose size is not what its variable says.
describe('a layer saved at another size than its variable', () => {
  function avatar() {
    const { editor, layer } = stage([
      frame('Avatar', { width: 24, height: 24, boundVariables: { width: 'Large' } })
    ])
    addVariables(editor, 'Size', ['Default'], { Large: [40], Gap: [8] })
    return { editor, width: () => layer('Avatar').width }
  }

  test('stays as saved while variables are added, copied and put in order', () => {
    const { editor, width } = avatar()
    editor.addVariable({
      id: 'Small',
      name: 'Small',
      type: 'FLOAT',
      collectionId: 'Size',
      valuesByMode: { Default: 0 },
      description: '',
      hiddenFromPublishing: false
    })
    editor.duplicateVariable('Large', 'Large copy')
    editor.setVariableOrder('Size', ['Small', 'Large'])
    expect(width()).toBe(24)
    while (editor.undo.canUndo) editor.undoAction()
    expect(width()).toBe(24)
  })

  test('takes the value once its variable gets one, and not when another does', () => {
    const { editor, width } = avatar()
    editor.updateVariableValue('Gap', 'Default', 12)
    expect(width()).toBe(24)
    editor.updateVariableValue('Large', 'Default', 48)
    expect(width()).toBe(48)
  })

  test('takes the value when a mode is chosen', () => {
    const { editor, width } = avatar()
    editor.setActiveMode('Size', 'Default')
    expect(width()).toBe(40)
  })

  test('is drawn again for a new value, and not for a new name, order or code', () => {
    const { editor } = avatar()
    const versions = () => ({ ...editor.state })
    const before = versions()
    editor.renameVariable('Large', 'Big')
    editor.setVariableOrder('Size', ['Gap', 'Large'])
    editor.updateVariableToken('Large', { codeSyntax: { WEB: 'var(--big)' } })
    const renamed = versions()
    expect(renamed.sceneVersion).toBeGreaterThan(before.sceneVersion)
    expect(renamed.canvasVersion).toBe(before.canvasVersion)
    editor.updateVariableValue('Large', 'Default', 48)
    expect(versions().canvasVersion).toBeGreaterThan(before.canvasVersion)
  })
})
