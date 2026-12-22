import { describe, expect, test } from 'bun:test'

import { create, oneOf, real53 } from 'lib0/prng'

import { LayerTree } from '@/app/collab/tree/layer-tree'

/** Every parent each layer was put under, with the counter of the move: `{ a: { page: 0 } }`. */
type Placements = Record<string, Record<string, number>>

const BASE: Placements = { root: {}, page: { root: 0 } }

function treeOf(placements: Placements): LayerTree {
  const tree = new LayerTree({ orphanParentOf: (id) => (id === 'page' ? 'root' : 'page') })
  for (const [id, parents] of Object.entries({ ...BASE, ...placements }))
    tree.setLayer(id, new Map(Object.entries(parents)), undefined)
  tree.resolve()
  return tree
}

/** The path of each layer up to the root, which a loop would never reach. */
function pathsIn(tree: LayerTree, ids: Iterable<string>): Record<string, string> {
  const pathOf = (id: string): string => {
    const path = [id]
    for (let up = tree.parentOf(id); up; up = tree.parentOf(up)) {
      expect(path).not.toContain(up)
      path.unshift(up)
    }
    expect(path[0]).toBe('root')
    return path.slice(1).join('/')
  }
  return Object.fromEntries(Array.from(ids, (id) => [id, pathOf(id)]))
}

const RESOLVED: [string, Placements, string[]][] = [
  ['its newest parent', { a: { page: 0 }, x: { page: 0, a: 1 } }, ['page/a/x']],
  [
    'its newest parent, not the last one named',
    { a: { page: 0 }, x: { a: 1, page: 2 } },
    ['page/a', 'page/x']
  ],
  [
    'the parent of the higher ID, of two as new as each other',
    { a: { page: 0 }, b: { page: 0 }, x: { b: 3, a: 3 } },
    ['page/a', 'page/b/x']
  ],
  [
    'the parent before, once the newest is gone',
    { a: { page: 0 }, x: { a: 1, gone: 2 } },
    ['page/a/x']
  ],
  ['its page, once all of them are gone', { x: { gone: 1, lost: 2 } }, ['page/x']],
  [
    'the parent before, when the newest closes a loop',
    { a: { page: 0, b: 1 }, b: { page: 0, a: 2 } },
    ['page/b/a']
  ],
  [
    'where it was, the higher ID of a loop whose moves are as new',
    { a: { page: 0, b: 1 }, b: { page: 0, a: 1 } },
    ['page/b/a']
  ],
  [
    'where it was, the last to move of a longer loop',
    { a: { page: 0, b: 1 }, b: { page: 0, c: 3 }, c: { page: 0, a: 2 } },
    ['page/b/a/c']
  ],
  [
    'the first parent that closes no loop, past several that do',
    { f: { page: 0 }, a: { f: 0, x: 1 }, b: { f: 0, x: 2 }, x: { f: 0, a: 3, b: 4 } },
    ['page/f/x/a', 'page/f/x/b']
  ]
]

describe('a layer is in', () => {
  test.each(RESOLVED)('%s', (_, placements, expected) => {
    const paths = Object.values(pathsIn(treeOf(placements), Object.keys(placements)))
    // The longest paths say where every layer is.
    expect(paths.filter((path) => !paths.some((other) => other.startsWith(`${path}/`)))).toEqual(
      expected
    )
  })
})

describe('a layer that is not where it was last put', () => {
  test('is known, and goes back there when it can', () => {
    const tree = treeOf({ a: { page: 0 }, x: { page: 0, a: 1, b: 2 } })
    expect([tree.parentOf('x'), tree.isDisplaced('x')]).toEqual(['a', true])
    tree.setLayer('b', new Map([['page', 3]]), undefined)
    expect(tree.resolve()).toContainEqual({ layerId: 'x', from: 'a', to: 'b' })
    expect(tree.isDisplaced('x')).toBe(false)
    tree.deleteLayer('b')
    expect(tree.resolve()).toEqual([{ layerId: 'x', from: 'b', to: 'a' }])
    expect(tree.isDisplaced('x')).toBe(true)
  })

  test('is given to a move that passes by it, which has to keep it there', () => {
    const tree = treeOf({ a: { page: 0, b: 1 }, b: { page: 0, a: 2 }, c: { a: 0 }, d: { page: 0 } })
    expect(tree.displacedAncestors(['c'])).toEqual(['b'])
    expect(tree.displacedAncestors(['d', 'page', null])).toEqual([])
  })
})

test('layers beside each other are in the order of their keys, then of their IDs', () => {
  const tree = treeOf({})
  const keys = { d: 'a', c: 'b', b: 'b', a: undefined }
  for (const [id, key] of Object.entries(keys)) tree.setLayer(id, new Map([['page', 0]]), key)
  tree.resolve()
  expect(tree.childrenOf('page')).toEqual(['a', 'd', 'b', 'c'])
  tree.setOrderKey('b', 'c')
  expect(tree.childrenOf('page')).toEqual(['a', 'd', 'c', 'b'])
})

/** One of several people who move the same layers, and hear of the others' moves later. */
class Person {
  readonly deleted = new Set<string>()
  private readonly tree: LayerTree

  constructor(private readonly placements: Placements) {
    this.tree = treeOf(placements)
  }

  get layers(): string[] {
    return Object.keys(this.placements).filter((id) => !this.deleted.has(id))
  }
  get paths() {
    return pathsIn(this.tree, this.layers)
  }
  /** The tree of someone who opens the document now. */
  get pathsAfresh() {
    const kept = this.layers.map((id) => [id, this.placements[id]])
    return pathsIn(treeOf(Object.fromEntries(kept)), this.layers)
  }

  /** Moves a layer as the app does: those displaced on the way are pinned where they are. */
  move(id: string, parent: string) {
    const counter = this.tree.maxCounter + 1
    const pinned = this.tree.displacedAncestors([this.tree.parentOf(id), parent])
    const moves = [...pinned.map((other) => [other, this.tree.parentOf(other) ?? '']), [id, parent]]
    for (const [layer, target] of moves) {
      this.placements[layer] = { ...this.placements[layer], [target]: counter }
      this.tree.placeLocally(layer, target, counter)
    }
  }

  delete(id: string) {
    for (const child of this.tree.childrenOf(id)) this.delete(child)
    this.deleted.add(id)
    this.tree.deleteLayer(id)
    this.tree.resolve()
  }

  hear({ placements, deleted }: Person) {
    for (const id of deleted) {
      this.deleted.add(id)
      this.tree.deleteLayer(id)
    }
    for (const id of this.layers) {
      const known = this.placements[id]
      const news = Object.entries(placements[id]).filter(
        ([parent, at]) => at > (known[parent] ?? -1)
      )
      if (news.length === 0) continue
      this.placements[id] = { ...known, ...Object.fromEntries(news) }
      this.tree.setLayer(id, new Map(Object.entries(this.placements[id])), undefined)
    }
    this.tree.resolve()
  }
}

test.each(Array.from({ length: 20 }, (_, index) => index + 1))(
  'three who move layers at random without hearing each other have one tree in the end (%d)',
  (seed) => {
    const random = create(seed)
    const start: Placements = {}
    for (let index = 0; index < 10; index++)
      start[`n${index}`] = { [oneOf(random, ['page', ...Object.keys(start)])]: 0 }
    const people = [1, 2, 3].map(() => new Person(structuredClone(start)))

    for (let round = 0; round < 8; round++) {
      for (let step = 0; step < 12; step++) {
        const person = oneOf(random, people)
        const { layers, paths } = person
        if (layers.length === 0) continue
        const id = oneOf(random, layers)
        if (real53(random) < 0.06) person.delete(id)
        else {
          const outside = layers.filter((other) => !paths[other].split('/').includes(id))
          person.move(id, oneOf(random, ['page', ...outside]))
        }
      }
      for (const person of people) for (const other of people) person.hear(other)
      for (const person of people) for (const other of people) person.hear(other)
      const [{ paths }] = people
      for (const person of people) {
        expect(person.paths).toEqual(paths)
        expect(person.pathsAfresh).toEqual(paths)
      }
    }
  }
)
