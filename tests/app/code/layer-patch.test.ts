import { beforeEach, describe, expect, test } from 'bun:test'

import { javascript } from '@codemirror/lang-javascript'
import { EditorState } from '@codemirror/state'

import { designJSXElement, selectionToJSXWithLayers } from '@kalka/design-jsx'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { layerLinks, linkedElements, setLayerLinks } from '@/components/code-editor/layers/links'
import { layerPatch } from '@/components/code-editor/layers/patch'

/** The code of one layer, kept up to date with the canvas as the code editor does. */
class LinkedCode {
  private state: EditorState

  constructor(
    private readonly graph: SceneGraph,
    rootId: string
  ) {
    const { code, layerIds } = selectionToJSXWithLayers([rootId], graph)
    const links = layerLinks({
      onActive: () => undefined,
      describe: (layerId) => designJSXElement(layerId, graph)
    })
    const extensions = [javascript({ jsx: true, typescript: true }), links]
    const state = EditorState.create({ doc: code, extensions })
    this.state = state.update({ effects: setLayerLinks.of({ kind: 'order', layerIds }) }).state
  }

  /** Types over the first occurrence of some code. */
  rewrite(code: string, insert: string) {
    const from = this.text.indexOf(code)
    this.state = this.state.update({ changes: { from, to: from + code.length, insert } }).state
  }

  /** Brings the canvas changes in. */
  patch() {
    const snippet = (layerId: string) => selectionToJSXWithLayers([layerId], this.graph)
    let patch = layerPatch(this.state, snippet)
    while (patch) {
      this.state = this.state.update(patch).state
      patch = layerPatch(this.state, snippet)
    }
  }

  get text(): string {
    return this.state.doc.toString()
  }

  /** The opening of each linked element's code, by the name of its layer. */
  get linked(): Array<[layer: string | undefined, code: string]> {
    return this.state.field(linkedElements).map(({ from, to, layerIds }) => {
      const [code] = this.state.sliceDoc(from, to).split(' w=')
      return [this.graph.getNode(layerIds[0])?.name, code]
    })
  }
}

describe('Canvas changes in linked Design JSX', () => {
  let graph: SceneGraph
  let root: SceneNode

  function add(name: string, parent = root, type: SceneNode['type'] = 'RECTANGLE') {
    return graph.createNode(type, parent.id, { name, x: 0, y: 0, width: 10, height: 10 })
  }

  beforeEach(() => {
    graph = new SceneGraph()
    const [page] = graph.getPages()
    root = graph.createNode('FRAME', page.id, { name: 'Root', width: 100, height: 100 })
  })

  /** What the code would be if it were written anew. */
  const generated = () => selectionToJSXWithLayers([root.id], graph).code

  test('opens an empty frame for the layers added to it, and links each to its own code', () => {
    const code = new LinkedCode(graph, root.id)
    add('A')
    add('B')
    code.patch()
    expect(code.text).toBe(generated())
    expect(code.linked.slice(1)).toEqual([
      ['A', '<Rectangle name="A"'],
      ['B', '<Rectangle name="B"']
    ])
  })

  test('still follows a frame after it got its first layer', () => {
    const code = new LinkedCode(graph, root.id)
    const child = add('A')
    code.patch()
    graph.updateNode(root.id, { width: 250 })
    graph.deleteNode(child.id)
    add('B')
    code.patch()
    expect(code.text).toContain('w={250}')
    expect(code.text).toContain('name="B"')
    expect(code.text).not.toContain('name="A"')
  })

  test('writes a layer above a first child that shares its line with its parent', () => {
    add('A')
    const code = new LinkedCode(graph, root.id)
    code.rewrite('\n  <Rectangle', '<Rectangle')
    graph.reorderChild(add('B').id, root.id, 0)
    code.patch()
    expect(code.text.indexOf('<Frame')).toBe(0)
    expect(code.text.indexOf('name="B"')).toBeGreaterThan(code.text.indexOf('name="Root"'))
    expect(code.text.indexOf('name="B"')).toBeLessThan(code.text.indexOf('name="A"'))
  })

  test('keeps what changed inside a layer that moved at the same time', () => {
    const group = add('Group', root, 'FRAME')
    const gone = add('Gone', group)
    const kept = add('Kept', group)
    add('Last')
    const code = new LinkedCode(graph, root.id)
    graph.deleteNode(gone.id)
    graph.updateNode(kept.id, { width: 77 })
    graph.reorderChild(group.id, root.id, 1)
    code.patch()
    expect(code.text).toBe(generated())
    expect(code.linked.map(([layer]) => layer)).toEqual(['Root', 'Last', 'Group', 'Kept'])
  })

  test('leaves an expression as written while the rest of its layer changes', () => {
    const child = add('A')
    const code = new LinkedCode(graph, root.id)
    code.rewrite('w={10}', 'w={size}')
    graph.updateNode(child.id, { width: 30, height: 40 })
    code.patch()
    expect(code.text).toContain('w={size} h={40}')
  })
})
