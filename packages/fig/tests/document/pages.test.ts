import { describe, expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { documentOf, idOf, instanceOf, layer, type Layer } from '#fig-tests/helpers/records'

import { createFigDocumentSession, materializeDocument } from '@kalka/fig'
import type { SceneGraph } from '@kalka/scene-graph'

// Kalka reads a page when it is shown. The components that a page needs from others come with it.

type Session = ReturnType<typeof createFigDocumentSession>

const text = (characters: string) => layer('TEXT', { textData: { characters } })
const symbol = (name: string, ...children: Layer[]) => layer('SYMBOL', { name }, children)
const page = (...children: Layer[]) => layer('CANVAS', {}, children)

/** A layer as its type, its text if it has one, and those in it. */
function outline(graph: SceneGraph, id: string): unknown[] {
  const node = graph.getNode(id)
  if (!node) throw new Error(`No layer ${id}`)
  const inside = graph.getChildren(id).map((child) => outline(graph, child.id))
  return [node.type, ...(node.text ? [node.text] : []), ...inside]
}

/** What a session has made of a record. */
function madeOf(session: Session, record: Layer): string {
  const { sources, componentIds } = session.checkpoint()
  const id = new Map(componentIds).get(idOf(record)) ?? new Map(sources).get(idOf(record))
  if (!id) throw new Error(`Nothing was made of ${record.record.name}`)
  return id
}

async function openPages(...pages: Layer[]) {
  // The first page of `documentOf` is empty here.
  const bytes = await figArchiveOf(documentOf(pages))
  const start = () => createFigDocumentSession(bytes)
  /** Another session for the same document, as when Kalka is closed and opened again. */
  const resume = (session: Session) =>
    createFigDocumentSession(bytes, {}, { graph: session.graph, checkpoint: session.checkpoint() })
  return { start, resume }
}

/**
 * A component within another. The first page has an instance of the inner one, and the second has
 * both, with an instance of the outer one if `used`.
 */
function drawNested({ used = true, nested = false } = {}) {
  const label = symbol('Label', text('Label'))
  const inner = symbol('Inner', text('Inner'), ...(nested ? [instanceOf(label)] : []))
  const outer = symbol('Outer', inner, text('Beside'), instanceOf(label))
  const placed = instanceOf(outer)
  const first = page(instanceOf(inner))
  const second = page(outer, label, ...(used ? [placed] : []))
  return { label, inner, outer, placed, first, second }
}

test('one page can be read with the components it uses, and nothing else of the others', () => {
  const shared = symbol('Shared', text('Shared'))
  const unrelated = text('Unrelated')
  const placed = instanceOf(shared)
  const [shown, library] = [page(placed), page(shared, unrelated)]
  const records = documentOf([shown, library])

  const whole = materializeDocument(records)
  const partial = materializeDocument(records, [], { pageIds: new Set([idOf(shown)]) })
  expect(whole.sources.has(idOf(unrelated))).toBe(true)
  expect(partial.sources.has(idOf(unrelated))).toBe(false)
  expect(partial.graph.getPages()).toHaveLength(whole.graph.getPages().length)
  const made = partial.sources.get(idOf(placed)) ?? ''
  expect(outline(partial.graph, made)).toEqual(['INSTANCE', ['TEXT', 'Shared']])

  const pageIds = new Set(['missing'])
  expect(() => materializeDocument(records, [], { pageIds })).toThrow('Unknown page')
})

describe.each([
  ['in one session', false],
  ['after opening the document again', true]
])('a page read after another, %s', (_when, again) => {
  test('has its component whole, around the one already there', async () => {
    const { outer, placed, first, second } = drawNested()
    const { start, resume } = await openPages(first, second)
    const alone = start()
    alone.loadPage(idOf(second))
    let session = start()
    session.loadPage(idOf(first))
    if (again) session = resume(session)
    session.loadPage(idOf(second))

    for (const record of [outer, placed])
      expect(outline(session.graph, madeOf(session, record))).toEqual(
        outline(alone.graph, madeOf(alone, record))
      )
    const [components, expected] = [session, alone].map(
      ({ graph }) => [...graph.getAllNodes()].filter(({ type }) => type === 'COMPONENT').length
    )
    expect(components).toBe(expected)
  })

  test('does not bring back what was deleted from the component already there', async () => {
    const { inner, outer, first, second } = drawNested({ used: false })
    const { start, resume } = await openPages(first, second)
    let session = start()
    session.loadPage(idOf(first))
    const { graph } = session
    const [{ id }] = graph.getChildren(madeOf(session, inner))
    graph.deleteNode(id)
    if (again) session = resume(session)
    session.loadPage(idOf(second))

    expect(outline(graph, madeOf(session, outer))).toEqual([
      'COMPONENT',
      ['COMPONENT'],
      ['TEXT', 'Beside'],
      ['INSTANCE', ['TEXT', 'Label']]
    ])
    const known = session.checkpoint().components.map(([component]) => component)
    expect(known).toContain(idOf(outer))
  })

  test('has instances without what was deleted deep in their component', async () => {
    const icon = symbol('Icon', text('Icon'))
    const header = symbol('Header', layer('FRAME', {}, [instanceOf(icon), text('Title')]))
    const placed = instanceOf(header)
    const [first, second] = [page(placed), page(icon, header)]
    const { start, resume } = await openPages(first, second)
    let session = start()
    session.loadPage(idOf(second))
    const { graph } = session
    const [frame] = graph.getChildren(madeOf(session, header))
    graph.deleteNode(graph.getChildren(frame.id)[0].id)
    if (again) session = resume(session)
    session.loadPage(idOf(first))

    expect(outline(graph, madeOf(session, placed))).toEqual([
      'INSTANCE',
      ['FRAME', ['TEXT', 'Title']]
    ])
  })
})

test('a layer deleted from a component is forgotten by sessions opened later', async () => {
  const { inner, first, second } = drawNested({ used: false })
  const { start, resume } = await openPages(first, second)
  const initial = start()
  initial.loadPage(idOf(first))
  const reopened = resume(initial)
  const component = madeOf(reopened, inner)
  reopened.graph.deleteNode(reopened.graph.getChildren(component)[0].id)
  const { components } = resume(reopened).checkpoint()
  const kept = new Map(components).get(idOf(inner))
  expect(kept?.nodes.map(({ nodeId }) => nodeId)).toEqual([component])
})

test('a component deleted before the page of the one around it is read is made again', async () => {
  // With an instance inside, whose layers have new ids each time they are made.
  const { inner, outer, first, second } = drawNested({ nested: true })
  const { start } = await openPages(first, second)
  const session = start()
  session.loadPage(idOf(first))
  session.graph.deleteNode(madeOf(session, inner))
  session.loadPage(idOf(second))
  const made = new Map(session.checkpoint().components).get(idOf(outer))
  expect(made?.nodes.length).toBeGreaterThan(5)
  for (const { nodeId } of made?.nodes ?? []) expect(session.graph.getNode(nodeId)).toBeDefined()
})
