import { describe, expect, test } from 'bun:test'

import { SceneGraph, setIdSession } from '@kalka/scene-graph'

import { Stage } from '../helpers/stage'

/** Ids counted up from 1 in one session: `7:1`, `7:2`… */
function counter(session: number) {
  let last = 0
  return () => `${session}:${++last}`
}

/** A document whose own ids are `7:1`, and `7:2` for its page. */
const numbered = () => new Stage([], new SceneGraph(counter(7)))

const make = ({ graph, page }: Stage) => graph.createNode('RECTANGLE', page).id

describe('ids made by a given generator', () => {
  test('go to all that a document holds', () => {
    const s = numbered()
    const { graph } = s
    expect([graph.rootId, s.page, make(s)]).toEqual(['7:1', '7:2', '7:3'])

    const colors = graph.createCollection('Colors')
    const primary = graph.createVariable('Primary', 'COLOR', colors.id)
    expect([colors.id, colors.defaultModeId, primary.id]).toEqual(['7:4', '7:5', '7:6'])

    expect(graph.createMode(colors.id, 'Dark')).toBe('7:7')
    expect(colors.modes.map(({ modeId }) => modeId)).toEqual(['7:5', '7:7'])
    expect(primary.valuesByMode).toHaveProperty(['7:7'])
    expect(graph.createMode('missing', 'Dark')).toBeUndefined()
  })

  test('step over those that something in the document has', () => {
    const s = numbered()
    const { graph } = s
    graph.createNode('RECTANGLE', s.page, { id: '7:3' })
    graph.addCollection({
      id: '7:4',
      name: 'Imported',
      modes: [{ modeId: '7:5', name: 'Light' }],
      defaultModeId: '7:5',
      variableIds: []
    })
    graph.addVariable({
      id: '7:6',
      name: 'Imported',
      type: 'FLOAT',
      collectionId: '7:4',
      valuesByMode: { '7:5': 1 },
      description: '',
      hiddenFromPublishing: false
    })
    expect(make(s)).toBe('7:7')

    graph.addMode('7:4', '7:8', 'Added later')
    expect(graph.createCollection('Made').id).toBe('7:9')
  })

  test('yield to the one a layer is asked to have, but not to one among its fields', () => {
    const { graph, page } = numbered()
    const layer = graph.createNodeWithId('8:1', 'RECTANGLE', page, { id: '8:2', width: 50 })
    expect(layer).toMatchObject({ id: '8:1', width: 50 })
    expect(graph.getNode('8:1')).toBe(layer)
    expect(graph.hasNode('8:2')).toBe(false)
    expect(graph.getChildren(page).map(({ id }) => id)).toEqual(['8:1'])
  })

  test('step over any number of them', () => {
    const s = numbered()
    for (let taken = 3; taken < 2003; taken++)
      s.graph.createNodeWithId(`7:${taken}`, 'RECTANGLE', s.page)
    expect(make(s)).toBe('7:2003')
  })

  test('differ within a collection even if the generator repeats itself', () => {
    const repeating = ['7:1', '7:2', 'twice', 'twice', '7:3'].values()
    const graph = new SceneGraph(() => repeating.next().value ?? 'no more')
    expect(graph.createCollection('Colors')).toMatchObject({ id: 'twice', defaultModeId: '7:3' })
  })

  test('are given up on when the generator only repeats itself', () => {
    expect(() => new SceneGraph(() => 'same')).toThrow('only returned IDs that are in use')
  })
})

test('an import makes ids with its own generator, until it ends or fails', () => {
  const s = numbered()
  const { graph } = s
  const made: string[] = []
  const note = () => made.push(make(s))
  const interrupted = () =>
    graph.applyImportedStateDuring(() => {
      note()
      graph.applyImportedStateDuring(note)
      graph.applyImportedStateDuring(note, counter(13))
      note()
      throw new Error('Interrupted')
    }, counter(12))

  expect(interrupted).toThrow('Interrupted')
  expect(graph.isApplyingImportedState).toBe(false)
  note()
  expect(made).toEqual(['12:1', '12:2', '13:1', '12:3', '7:3'])
})

describe('ids made without a generator', () => {
  const partsOf = (id: string) => id.split(':').map(Number)

  test('count up in a session of their own, which is never a reserved one', () => {
    const { graph, page } = new Stage()
    const [session, first] = partsOf(graph.rootId)
    expect(partsOf(page)).toEqual([session, first + 1])
    expect(session).toBeWithin(2, 2 ** 31)
  })

  test('are of the session that was set', () => {
    const before = setIdSession(2_000_000_000)
    try {
      const { graph, page } = new Stage()
      const ids = [graph.rootId, page, graph.createCollection('Colors').id]
      expect(ids.map((id) => partsOf(id)[0])).toEqual(ids.map(() => 2_000_000_000))
    } finally {
      setIdSession(before)
    }
    expect(partsOf(new SceneGraph().rootId)[0]).toBe(before)
  })

  // Figma reads both parts as signed 32-bit integers, and refuses a paste with larger ones.
  test.each([-1, 1.5, 2 ** 31, 2 ** 32, Number.NaN])('cannot be of session %d', (session) => {
    expect(() => setIdSession(session)).toThrow(RangeError)
  })
})
