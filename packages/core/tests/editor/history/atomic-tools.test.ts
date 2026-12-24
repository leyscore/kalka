import { describe, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '#core-tests/helpers/assert'
import { addVariables } from '#core-tests/helpers/variables'

import { createEditor, executeAtomicTool } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { SceneGraph } from '@kalka/scene-graph'

const toolNamed = (name: string) =>
  expectDefined(
    ALL_TOOLS.find((tool) => tool.name === name),
    `the ${name} tool`
  )

/** A document with a layer, a component and its instance, and a colour, all apart from the page. */
function bench() {
  const editor = createEditor()
  const { graph, undo } = editor
  const figma = new FigmaAPI(graph)
  const shape = figma.createRectangle()
  const button = figma.createComponent()
  const placed = button.createInstance()
  addVariables(editor, 'Theme', ['light'], { Brand: [{ r: 1, g: 0, b: 0, a: 1 }], Gap: [8] })

  const all = () =>
    structuredClone({
      layers: graph.copyNodeMap(),
      variables: graph.variables,
      collections: graph.variableCollections,
      instances: graph.instanceIndex,
      modes: graph.activeMode
    })
  return {
    editor,
    graph,
    figma,
    undo,
    shape,
    button,
    placed,
    all,
    fade: (value: number, options?: Parameters<typeof executeAtomicTool>[4]) =>
      executeAtomicTool(editor, figma, toolNamed('set_opacity'), { id: shape.id, value }, options),
    /** Runs a tool that does this. */
    run: (execute: () => unknown) =>
      executeAtomicTool(editor, figma, { ...toolNamed('set_opacity'), execute }, {})
  }
}

describe('a tool an agent runs is one step', () => {
  test('named after who ran it', () => {
    const { undo, fade } = bench()
    fade(0.5)
    expect(undo.undoLabel).toBe('Agent: set_opacity')
    fade(0.25, { label: 'Claude' })
    expect(undo.undoLabel).toBe('Claude: set_opacity')
  })

  test('for each run, even of several at once', async () => {
    const { undo, shape, fade } = bench()
    await Promise.all([0.5, 0.25].map(async (value) => fade(value)))
    const seen = [shape.opacity]
    while (undo.canUndo) {
      undo.undo()
      seen.push(shape.opacity)
    }
    expect(seen).toEqual([0.25, 0.5, 1])
  })

  test('that instances follow, both ways', async () => {
    const { editor, figma, undo, button, placed } = bench()
    const settled = async (go: () => unknown) => {
      go()
      await Promise.resolve()
      return [button.opacity, placed.opacity]
    }
    await settled(() => undefined)
    const tool = toolNamed('set_opacity')
    const fadeButton = () => executeAtomicTool(editor, figma, tool, { id: button.id, value: 0.5 })
    expect(await settled(fadeButton)).toEqual([0.5, 0.5])
    expect(await settled(() => undo.undo())).toEqual([1, 1])
    expect(await settled(() => undo.redo())).toEqual([0.5, 0.5])
  })

  test('undone where it ran, whatever page is open and whatever was edited since', () => {
    const { figma, undo, shape, fade } = bench()
    const home = figma.currentPage.id
    fade(0.5)
    figma.currentPage = figma.createPage()
    const elsewhere = figma.currentPage.id
    shape.name = 'Renamed since'
    const read = () => [shape.opacity, shape.name, shape.parent?.id, figma.currentPage.id]
    undo.undo()
    expect(read()).toEqual([1, 'Renamed since', home, elsewhere])
    undo.redo()
    expect(read()).toEqual([0.5, 'Renamed since', home, elsewhere])
  })

  test('that covers a variable and the layers it colours on another page', () => {
    const { editor, figma, undo, shape, graph } = bench()
    executeAtomicTool(editor, figma, toolNamed('set_fill'), { id: shape.id, color: '#ff0000' })
    figma.bindVariable(shape.id, 'fills/0/color', 'Brand')
    figma.currentPage = figma.createPage()
    const green = { id: 'Brand', mode: 'light', value: '#00ff00' }
    executeAtomicTool(editor, figma, toolNamed('set_variable'), green)
    const brand = () => graph.variables.get('Brand')?.valuesByMode.light
    expect(brand()).toMatchObject({ r: 0, g: 1 })
    undo.undo()
    expect(brand()).toMatchObject({ r: 1, g: 0 })
    undo.redo()
    expect(brand()).toMatchObject({ r: 0, g: 1 })
  })

  test('unless it changes nothing', () => {
    const { undo, fade } = bench()
    fade(1)
    expect(undo.canUndo).toBe(false)
  })
})

describe('a field that is missing, or there and undefined, comes back the same', () => {
  type State = 'missing' | 'undefined' | 'set'
  const states: State[] = ['missing', 'undefined', 'set']
  const turns = states.flatMap((from) =>
    states.filter((to) => to !== from).map((to) => [from, to] as const)
  )

  /** The states of `booleanOperation` on a layer, and of `key` on a variable. */
  function switches() {
    const { graph, undo, shape, run } = bench()
    const layer = getNodeOrThrow(graph, shape.id)
    const variable = expectDefined(graph.variables.get('Gap'), 'the variable')
    const stateOf = (record: object, field: string): State => {
      if (!Object.hasOwn(record, field)) return 'missing'
      return Reflect.get(record, field) === undefined ? 'undefined' : 'set'
    }
    return {
      undo,
      run,
      of: {
        layer: {
          read: () => stateOf(layer, 'booleanOperation'),
          put: (state: State) => {
            const fields = { booleanOperation: state === 'set' ? ('UNION' as const) : undefined }
            if (state === 'missing') graph.setNodeFieldsRaw(layer.id, {}, ['booleanOperation'])
            else graph.setNodeFieldsRaw(layer.id, fields)
          }
        },
        variable: {
          read: () => stateOf(variable, 'key'),
          put: (state: State) => {
            if (state === 'missing') Reflect.deleteProperty(variable, 'key')
            else Reflect.set(variable, 'key', state === 'set' ? 'a-key' : undefined)
          }
        }
      }
    }
  }

  for (const kind of ['layer', 'variable'] as const)
    test.each(turns)(`on a ${kind}, from %s to %s`, (from, to) => {
      const { undo, run, of } = switches()
      const { read, put } = of[kind]
      put(from)
      run(() => put(to))
      expect(read()).toBe(to)
      undo.undo()
      expect(read()).toBe(from)
      undo.redo()
      expect(read()).toBe(to)
    })
})

describe('a tool that goes wrong leaves no trace', () => {
  type Bench = ReturnType<typeof bench>
  const structural: [string, (on: Bench) => unknown][] = [
    ['creates a layer', ({ button }) => button.createInstance()],
    ['deletes a layer', ({ placed }) => placed.remove()],
    ['moves a layer', ({ graph, shape, button }) => graph.reparentNode(shape.id, button.id)],
    ['creates a variable', ({ graph }) => graph.createVariable('New', 'FLOAT', 'Theme', 4)],
    ['deletes a variable', ({ graph }) => graph.removeVariable('Gap')],
    ['deletes a collection', ({ graph }) => graph.removeCollection('Theme')]
  ]
  const hidden: [string, (on: Bench) => unknown][] = [
    [
      'swaps a layer for a copy',
      ({ graph, shape }) => graph.setNodeRaw(structuredClone(getNodeOrThrow(graph, shape.id)))
    ],
    [
      'swaps a variable for a copy',
      ({ graph }) =>
        graph.variables.set('Gap', structuredClone(graph.variables.get('Gap')) as never)
    ],
    [
      'loses track of an instance',
      ({ graph, button, placed }) => graph.instanceIndex.get(button.id)?.delete(placed.id)
    ]
  ]

  test.each([...structural, ...hidden])('when it %s and calls it a success', (_, act) => {
    const on = bench()
    const before = on.all()
    const [layer, variable] = [on.graph.getNode(on.shape.id), on.graph.variables.get('Gap')]
    expect(() => on.run(() => act(on))).toThrow('Atomic tools must not')
    expect(on.all()).toEqual(before)
    expect(on.graph.getNode(on.shape.id)).toBe(layer)
    expect(on.graph.variables.get('Gap')).toBe(variable)
    expect(on.undo.canUndo).toBe(false)
  })

  test.each([['edits a layer', () => undefined], ...structural] as typeof structural)(
    'when it %s, then fails',
    (_, act) => {
      const on = bench()
      const before = on.all()
      const placed = on.graph.getNode(on.placed.id)
      const fail = () => {
        on.shape.opacity = 0.25
        act(on)
        throw new Error('out of paint')
      }
      expect(() => on.run(fail)).toThrow('out of paint')
      expect(on.all()).toEqual(before)
      expect(on.graph.getNode(on.placed.id)).toBe(placed)
      expect(on.undo.canUndo).toBe(false)
    }
  )

  test('when it answers with an error', () => {
    const { editor, figma, undo } = bench()
    const missing = { id: 'missing', value: 0 }
    expect(() => executeAtomicTool(editor, figma, toolNamed('set_opacity'), missing)).toThrow()
    expect(undo.canUndo).toBe(false)
  })
})

describe('a tool does not start', () => {
  test('once it is called off', () => {
    const { shape, fade } = bench()
    expect(() => fade(0.5, { signal: AbortSignal.abort() })).toThrow()
    expect(shape.opacity).toBe(1)
  })

  test('on a document that was closed or replaced', () => {
    const { editor, figma, shape, fade } = bench()
    expect(() => fade(0.5, { isLive: () => false })).toThrow('no longer open')
    const replaced = { ...editor, graph: new SceneGraph() }
    const args = { id: shape.id, value: 0.5 }
    expect(() => executeAtomicTool(replaced, figma, toolNamed('set_opacity'), args)).toThrow(
      'no longer open'
    )
    expect(shape.opacity).toBe(1)
  })
})
