import { describe, expect, test } from 'bun:test'

import { paintOf } from '#core-tests/helpers/sketch'

import { parseFigmaClipboard, buildFigmaClipboardHTML } from '@kalka/core/clipboard'
import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile } from '@kalka/core/io/formats/fig'
import {
  createSlotProperty,
  recordInstanceOverride,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

const RED = { r: 1, g: 0, b: 0, a: 1 }
const solid = (color: typeof RED): SceneNode['fills'] => [paintOf(color)]

async function reopen(graph: SceneGraph): Promise<SceneGraph> {
  const bytes = await exportFigFile(graph)
  return parseFigFile(new Uint8Array(bytes).buffer, { populate: 'all' })
}

interface Look {
  type: string
  name: string
  text: string
  size: [number, number]
  opacity: number
  color: unknown
  children: Look[]
}

function look(graph: SceneGraph, id: string): Look {
  const node = graph.getNode(id)
  if (!node) throw new Error(`No layer ${id}`)
  return {
    type: node.type,
    name: node.name,
    text: node.text,
    size: [Math.round(node.width), Math.round(node.height)],
    opacity: Math.round(node.opacity * 100) / 100,
    color: node.fills[0]?.color ?? null,
    children: node.childIds.map((child) => look(graph, child))
  }
}

/** What the visible pages show, without the names of pages. */
function shown(graph: SceneGraph): Look[] {
  return graph.getPages().flatMap((page) => page.childIds.map((id) => look(graph, id)))
}

function onlyInstance(graph: SceneGraph, name: string): Readonly<SceneNode> {
  const page = new Set(graph.getPages().flatMap(({ childIds }) => childIds))
  const found = graph
    .nodesOfType('INSTANCE')
    .find((node) => node.name === name && page.has(node.id))
  if (!found) throw new Error(`No instance ${name}`)
  return found
}

/** A page with a Button component, a Card component that holds one, and two cards. */
function cards() {
  const editor = createEditor()
  const { graph } = editor
  const pageId = editor.state.currentPageId
  const button = graph.createNode('COMPONENT', pageId, { name: 'Button', width: 100, height: 40 })
  graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy', width: 60, height: 20 })
  const card = graph.createNode('COMPONENT', pageId, { name: 'Card', width: 300, height: 200 })
  graph.createNode('RECTANGLE', card.id, { name: 'Cover', width: 50, height: 50 })
  const nested = graph.createInstance(button.id, card.id)
  const first = graph.createInstance(card.id, pageId, { x: 400 })
  const second = graph.createInstance(card.id, pageId, { x: 800 })
  if (!nested || !first || !second) throw new Error('No instance')
  return { editor, graph, pageId, button, card, nested, first, second }
}

type Cards = ReturnType<typeof cards>

function layer({ graph }: Cards, instance: Readonly<SceneNode>, ...path: number[]): string {
  let id = instance.id
  for (const index of path) id = graph.getNode(id)?.childIds[index] ?? ''
  return id
}

function remove({ editor }: Cards, ...ids: string[]): void {
  editor.select(ids)
  editor.deleteSelected()
}

/** A page with a component, placed on it, that holds a card, which holds a button. */
function placeSection({ graph, pageId, card }: Cards) {
  const section = graph.createNode('COMPONENT', pageId, {
    name: 'Section',
    width: 400,
    height: 300
  })
  graph.createInstance(card.id, section.id)
  graph.createInstance(section.id, pageId, { x: 1200 })
  return section
}

function detach({ editor, first }: Cards): void {
  editor.select([first.id])
  editor.detachInstance()
}

const CASES: Record<string, (doc: Cards) => void> = {
  'a component that holds an instance of one that holds another': (doc) =>
    remove(doc, placeSection(doc).id),
  'all three components, each in the next': (doc) =>
    remove(doc, placeSection(doc).id, doc.card.id, doc.button.id),
  'the component, then the link of an instance to it': (doc) => {
    remove(doc, doc.card.id)
    detach(doc)
  },
  'both components, then the link of an instance to them': (doc) => {
    remove(doc, doc.card.id, doc.button.id)
    detach(doc)
  },
  'the component': (doc) => remove(doc, doc.card.id),
  'the component inside the component': (doc) => remove(doc, doc.button.id),
  'both components': (doc) => remove(doc, doc.card.id, doc.button.id),
  'both components, one after the other': (doc) => {
    remove(doc, doc.button.id)
    remove(doc, doc.card.id)
  },
  'the component of changed instances': (doc) => {
    doc.editor.updateNodeWithUndo(layer(doc, doc.first, 0), { fills: solid(RED) })
    doc.editor.updateNodeWithUndo(layer(doc, doc.second, 0), { opacity: 0.5 })
    doc.editor.updateNodeWithUndo(doc.second.id, { width: 555 })
    remove(doc, doc.card.id)
  },
  'the component of an instance with other text inside': (doc) => {
    doc.editor.updateNodeWithUndo(layer(doc, doc.first, 1, 0), { text: 'Sell' })
    remove(doc, doc.card.id)
  },
  'both components of an instance with other text inside': (doc) => {
    doc.editor.updateNodeWithUndo(layer(doc, doc.first, 1, 0), { text: 'Sell' })
    remove(doc, doc.card.id, doc.button.id)
  },
  'the component when every instance changed the same layers': (doc) => {
    for (const [index, card] of [doc.first, doc.second].entries()) {
      doc.editor.updateNodeWithUndo(layer(doc, card, 0), { opacity: 0.2 + index / 2 })
      doc.editor.updateNodeWithUndo(layer(doc, card, 1, 0), { text: `Sell ${index}` })
    }
    doc.editor.updateNodeWithUndo(layer(doc, doc.first, 1), { fills: solid(RED) })
    remove(doc, doc.card.id)
  },
  'the component whose own button has other text': (doc) => {
    doc.editor.updateNodeWithUndo(layer(doc, doc.nested, 0), { text: 'Sell' })
    remove(doc, doc.card.id)
  },
  'a component whose layer moved out first': (doc) => {
    doc.graph.reparentNode(layer(doc, doc.card, 0), doc.pageId)
    remove(doc, doc.card.id)
  },
  'a component whose layers all moved out first': (doc) => {
    const { graph, card, pageId } = doc
    for (const { id } of graph.getChildren(card.id)) graph.reparentNode(id, pageId)
    remove(doc, card.id)
  },
  'a component along with the one inside it': (doc) => {
    const { graph, pageId, button } = doc
    const kit = graph.createNode('COMPONENT', pageId, { name: 'Kit', width: 400, height: 90 })
    graph.createInstance(button.id, pageId, { x: 1600 })
    graph.reparentNode(button.id, kit.id)
    graph.createInstance(kit.id, pageId, { x: 2000 })
    remove(doc, kit.id)
  }
}

describe('.fig files of a document whose component was deleted', () => {
  for (const [name, act] of Object.entries(CASES)) {
    test(`keep the instances after deleting ${name}`, async () => {
      const doc = cards()
      act(doc)
      const before = shown(doc.graph)
      const opened = await reopen(doc.graph)
      expect(shown(opened)).toEqual(before)
      expect(shown(await reopen(opened))).toEqual(before)
    })

    test(`keep the instances after deleting ${name} from an opened file`, async () => {
      const doc = cards()
      const graph = await reopen(doc.graph)
      const editor = createEditor({ graph })
      const pageId = graph.getPages()[0]?.id ?? ''
      const find = (type: SceneNode['type'], label: string, x?: number) => {
        const node = graph
          .getChildren(pageId)
          .find(
            (child) => child.type === type && child.name === label && (x ?? child.x) === child.x
          )
        if (!node) throw new Error(`No ${label}`)
        return node
      }
      const card = find('COMPONENT', 'Card')
      const nested = graph.getNode(card.childIds[1] ?? '')
      if (!nested) throw new Error('No nested button')
      act({
        editor,
        graph,
        pageId,
        card,
        nested,
        button: find('COMPONENT', 'Button'),
        first: find('INSTANCE', 'Card', 400),
        second: find('INSTANCE', 'Card', 800)
      })
      const before = shown(graph)
      expect(shown(await reopen(graph))).toEqual(before)
    })
  }

  test('do not change the open document', async () => {
    const doc = cards()
    remove(doc, doc.card.id)
    const pages = doc.graph.getPages(true).length
    const count = doc.graph.nodeCount
    await exportFigFile(doc.graph)
    expect(doc.graph.getPages(true)).toHaveLength(pages)
    expect(doc.graph.nodeCount).toBe(count)
    expect(doc.graph.hasNode(doc.card.id)).toBe(false)
  })

  test('hold the component as before once the deletion is undone', async () => {
    const doc = cards()
    const before = shown(doc.graph)
    remove(doc, doc.card.id)
    await exportFigFile(doc.graph)
    doc.editor.undoAction()
    const opened = await reopen(doc.graph)
    expect(shown(opened)).toEqual(before)
    expect(opened.getPages(true)).toHaveLength(1)
  })

  test('keep the instances when the page of the component was deleted', async () => {
    const doc = cards()
    const other = doc.graph.addPage('Components')
    doc.graph.reparentNode(doc.card.id, other.id)
    doc.graph.deleteNode(other.id)
    const before = shown(doc.graph)
    expect(shown(await reopen(doc.graph))).toEqual(before)
  })

  test('keep the instances of a deleted variant and of a deleted set', async () => {
    const editor = createEditor()
    const { graph } = editor
    const pageId = editor.state.currentPageId
    const set = graph.createNode('COMPONENT_SET', pageId, {
      name: 'Badge',
      width: 300,
      height: 100
    })
    const variants = ['Size=Small', 'Size=Large'].map((name, index) => {
      const variant = graph.createNode('COMPONENT', set.id, {
        name,
        width: 40 + index * 40,
        height: 20
      })
      graph.createNode('TEXT', variant.id, { name: 'Label', text: name, width: 30, height: 10 })
      return variant
    })
    for (const { id } of variants) graph.createInstance(id, pageId)
    editor.select([variants[1]?.id ?? ''])
    editor.deleteSelected()
    const one = shown(graph)
    expect(shown(await reopen(graph))).toEqual(one)
    editor.select([set.id])
    editor.deleteSelected()
    const none = shown(graph)
    expect(shown(await reopen(graph))).toEqual(none)
  })

  test('let an instance take a new change after the file is opened', async () => {
    const doc = cards()
    remove(doc, doc.card.id)
    const opened = await reopen(doc.graph)
    const editor = createEditor({ graph: opened })
    const instance = onlyInstance(opened, 'Card')
    editor.updateNodeWithUndo(instance.childIds[0] ?? '', { fills: solid(RED) })
    const before = shown(opened)
    expect(shown(await reopen(opened))).toEqual(before)
  })
})

test('copying an instance of a deleted component keeps its layers', async () => {
  const doc = cards()
  remove(doc, doc.card.id)
  const instance = doc.graph.getNode(doc.first.id)
  if (!instance) throw new Error('No instance')
  const html = await buildFigmaClipboardHTML([instance], doc.graph)
  const pasted = await parseFigmaClipboard(html ?? '')
  const names = pasted?.nodes.map(({ name }) => name)
  expect(names).toContain('Cover')
})

const COPIED: Record<string, (doc: Cards) => string> = {
  'an instance that holds another': ({ first }) => first.id,
  'an instance of a deleted component': (doc) => {
    remove(doc, doc.card.id)
    return doc.first.id
  },
  'an instance out of one of a deleted component': (doc) => {
    remove(doc, doc.card.id)
    return doc.first.childIds[1]
  }
}

test.each(Object.keys(COPIED))('%s pastes into another window', async (name) => {
  const doc = cards()
  const id = COPIED[name](doc)
  doc.editor.select([id])
  const { html } = await doc.editor.prepareCopy()
  const other = createEditor()
  await other.pasteFromHTML(html)
  expect(shown(other.graph)).toEqual([look(doc.graph, id)])
})

describe('.fig files of a document with a slot in a component', () => {
  /** A Panel component whose Body frame is a slot, used in a Card, with an instance of each. */
  function panels() {
    const editor = createEditor()
    const { graph } = editor
    const pageId = editor.state.currentPageId
    const panel = graph.createNode('COMPONENT', pageId, { name: 'Panel', width: 200, height: 200 })
    const body = graph.createNode('FRAME', panel.id, { name: 'Body', width: 180, height: 90 })
    graph.createNode('TEXT', body.id, { name: 'Hint', text: 'Hint', width: 60, height: 20 })
    createSlotProperty(graph, body.id, '900:1')
    const card = graph.createNode('COMPONENT', pageId, { name: 'Card', width: 300, height: 300 })
    const nested = graph.createInstance(panel.id, card.id)
    const alone = graph.createInstance(panel.id, pageId, { x: 400 })
    const outer = graph.createInstance(card.id, pageId, { x: 800 })
    if (!nested || !alone || !outer) throw new Error('No instance')
    const fill = (instance: Readonly<SceneNode>) => {
      const slot = graph.getNode(instance.childIds[0] ?? '')
      if (!slot) throw new Error('No slot')
      const shape = editor.createShape('RECTANGLE', 5, 5, 20, 20, slot.id)
      editor.updateNodeWithUndo(shape, { fills: solid(RED) })
    }
    const fillInside = (instance: Readonly<SceneNode>) => {
      const inner = graph.getNode(instance.childIds[0] ?? '')
      if (!inner) throw new Error('No nested instance')
      fill(inner)
    }
    const remove = (...ids: string[]) => {
      editor.select(ids)
      editor.deleteSelected()
    }
    return { graph, pageId, panel, card, nested, alone, outer, fill, fillInside, remove }
  }

  const SLOTS: Record<string, (doc: ReturnType<typeof panels>) => void> = {
    'not filled': ({ remove, panel }) => remove(panel.id),
    'filled in one of them': ({ fill, remove, alone, panel }) => {
      fill(alone)
      remove(panel.id)
    },
    'filled in the one changed least': ({ graph, fill, remove, alone, nested, outer, panel }) => {
      fill(alone)
      for (const id of [nested.id, outer.childIds[0]]) {
        const [slot] = graph.getChildren(id)
        for (const [index, target] of [id, slot.id, ...slot.childIds].entries())
          graph.updateNode(target, { opacity: 0.5 + index / 10 })
        for (const target of [id, slot.id, ...slot.childIds])
          recordInstanceOverride(graph, target, ['opacity'])
      }
      remove(panel.id)
    },
    'filled in each of them': ({ graph, fill, remove, alone, nested, panel, card }) => {
      fill(alone)
      fill(nested)
      graph.syncInstances(card.id)
      remove(panel.id)
    },
    'filled, the component around it deleted too': ({
      fill,
      remove,
      alone,
      nested,
      panel,
      card
    }) => {
      fill(alone)
      fill(nested)
      remove(panel.id, card.id)
    },
    'filled inside another instance': (doc) => {
      doc.fillInside(doc.outer)
      doc.remove(doc.panel.id)
    },
    'filled inside another instance, both components deleted': (doc) => {
      doc.fillInside(doc.outer)
      doc.remove(doc.card.id, doc.panel.id)
    }
  }

  test('keep what an instance inside another one has in its slot', async () => {
    const { graph, outer, fillInside } = panels()
    fillInside(outer)
    const before = shown(graph)
    const opened = await reopen(graph)
    expect(shown(opened)).toEqual(before)
    expect(shown(await reopen(opened))).toEqual(before)
  })

  for (const [name, change] of Object.entries(SLOTS)) {
    test(`keep the instances of a deleted component whose slot is ${name}`, async () => {
      const doc = panels()
      change(doc)
      const before = shown(doc.graph)
      expect(shown(await reopen(doc.graph))).toEqual(before)
    })
  }
})

test('an instance of a component inside a deleted one keeps its layers', async () => {
  const editor = createEditor()
  const { graph } = editor
  const page = editor.state.currentPageId
  const outer = graph.createNode('COMPONENT', page, { name: 'Outer', width: 200, height: 200 })
  const inner = graph.createNode('COMPONENT', outer.id, { name: 'Inner', width: 100, height: 100 })
  graph.createNode('TEXT', inner.id, { name: 'Label', text: 'Hello' })
  const placed = graph.createInstance(outer.id, page)
  editor.select([outer.id])
  editor.deleteSelected()
  // Only what the instance shows of Inner is left to make another from.
  const [copy] = graph.getChildren(placed?.id ?? '')
  const made = editor.createInstanceFromComponent(copy.id, 300, 0)

  const opened = await reopen(await reopen(graph))
  const again = opened.getNode(made ?? '')
  expect(again?.type).toBe('INSTANCE')
  expect(opened.getChildren(again?.id ?? '').map(({ name, text }) => [name, text])).toEqual([
    ['Label', 'Hello']
  ])
  const [shownInside] = opened.getChildren(placed?.id ?? '')
  expect(opened.getChildren(shownInside.id)).toHaveLength(1)
})

test('a component that lost its last layer is saved empty, inside other instances too', async () => {
  const { editor, graph, button, first } = cards()
  editor.select([...button.childIds])
  editor.deleteSelected()
  await Bun.sleep(0)
  const before = shown(graph)
  expect(look(graph, first.id).children.at(-1)).toMatchObject({ type: 'INSTANCE', children: [] })
  expect(shown(await reopen(graph))).toEqual(before)
})
