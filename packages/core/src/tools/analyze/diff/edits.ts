import { sceneNodeAttributes, sceneNodeToJSX } from '@kalka/design-jsx'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { stayingPlaces } from './alignment'

/** One edit to a layer tree; a list of them turns the old tree into the new one. */
export type TreeEdit = LayerEdit | LayerAddition

interface Located {
  /** Names from the root down, for people to read. */
  path: string
}

/** An edit to a layer the old tree has. */
type LayerEdit = Located & { id: string } & (AttributeChange | { kind: 'remove' } | Move)

interface AttributeChange {
  kind: 'update'
  /** JSX attributes the layer has now and loses, as the export prints them. */
  removed: string[]
  /** JSX attributes it gains. */
  added: string[]
}

interface Move {
  kind: 'move'
  index: number
}

interface LayerAddition extends Located {
  kind: 'add'
  jsx: string
  parentId: string
  index: number
}

/** A tree to compare: a layer and those below it, in the document that holds them. */
export interface TreeRoot {
  graph: SceneGraph
  id: string
}

export interface TreeComparison {
  /**
   * How layers find their counterparts: by ID between two states of one document, or by name
   * path between copies and files, whose IDs differ.
   */
  match: 'id' | 'path'
  /** Levels below the roots to compare; every level when left out. */
  depth?: number
  /** Leaves the roots' names out, as a copy is usually renamed. */
  ignoreRootName?: boolean
}

/** Paths are for reading; IDs locate layers, so a name's line breaks can become spaces. */
function pathTo(parentPath: string, { name }: SceneNode): string {
  return `${parentPath}/${name.replace(/[\r\n]+/g, ' ')}`
}

function printedAttributes(graph: SceneGraph, id: string): Map<string, string> {
  const attributes = sceneNodeAttributes(id, graph) ?? []
  return new Map(attributes.map(({ name, source }) => [name, source]))
}

/**
 * A layer's children under the keys that match them to their counterparts. Siblings sharing a
 * type and a name are numbered, so each meets its counterpart and not its namesake.
 */
function keyedChildren(
  graph: SceneGraph,
  parent: SceneNode,
  match: TreeComparison['match']
): Map<string, SceneNode> {
  const children = graph.getChildren(parent.id)
  if (match === 'id') return new Map(children.map((child) => [child.id, child]))
  const namesakes = new Map<string, number>()
  return new Map(
    children.map((child) => {
      const label = `${child.type}:${child.name}`
      const nth = namesakes.get(label) ?? 0
      namesakes.set(label, nth + 1)
      return [`${nth}:${label}`, child]
    })
  )
}

/** Walks two trees together and collects the edits between them. */
class TreeWalk {
  readonly edits: TreeEdit[] = []

  constructor(
    private readonly before: SceneGraph,
    private readonly after: SceneGraph,
    private readonly match: TreeComparison['match']
  ) {}

  layer(was: SceneNode, now: SceneNode, path: string, depth: number, ignored?: string): void {
    const losing = printedAttributes(this.before, was.id)
    const gaining = printedAttributes(this.after, now.id)
    for (const [name, source] of losing) {
      if (name !== ignored && gaining.get(name) !== source) continue
      losing.delete(name)
      gaining.delete(name)
    }
    if (ignored) gaining.delete(ignored)
    if (losing.size + gaining.size > 0) {
      const [removed, added] = [[...losing.values()], this.inOldOrder(losing, gaining)]
      this.edits.push({ kind: 'update', path, id: was.id, removed, added })
    }
    if (depth > 0) this.children(was, now, path, depth - 1)
  }

  /** New values in the order of the old ones they replace, then the attributes only now set. */
  private inOldOrder(losing: Map<string, string>, gaining: Map<string, string>): string[] {
    const names = new Set([...losing.keys(), ...gaining.keys()])
    return [...names].flatMap((name) => gaining.get(name) ?? [])
  }

  private children(was: SceneNode, now: SceneNode, path: string, depth: number): void {
    const oldChildren = keyedChildren(this.before, was, this.match)
    const newChildren = keyedChildren(this.after, now, this.match)
    const oldPlaces = new Map([...oldChildren.keys()].map((key, place) => [key, place]))
    const newKeys = [...newChildren.keys()]
    const staying = stayingPlaces(newKeys.map((key) => oldPlaces.get(key) ?? -1))

    const newPlaces = new Map<string, number>()
    for (const [key, child] of newChildren) {
      const index = newPlaces.size
      newPlaces.set(key, index)
      const counterpart = oldChildren.get(key)
      if (counterpart) this.layer(counterpart, child, pathTo(path, counterpart), depth)
      else {
        const jsx = sceneNodeToJSX(child.id, this.after)
        this.edits.push({ kind: 'add', path: pathTo(path, child), parentId: was.id, index, jsx })
      }
    }

    const removals: TreeEdit[] = []
    for (const [key, child] of oldChildren) {
      const index = newPlaces.get(key)
      const target = { path: pathTo(path, child), id: child.id }
      if (index === undefined) removals.push({ kind: 'remove', ...target })
      else if (!staying.has(index)) this.edits.push({ kind: 'move', ...target, index })
    }
    this.edits.push(...removals)
  }
}

/**
 * The edits that turn the tree `from` into the tree `to`. Each names a layer of `from`, and
 * moves and additions give the place it ends up at. No edits when either root is missing.
 */
export function treeEdits(from: TreeRoot, to: TreeRoot, options: TreeComparison): TreeEdit[] {
  const was = from.graph.getNode(from.id)
  const now = to.graph.getNode(to.id)
  if (!was || !now) return []
  const walk = new TreeWalk(from.graph, to.graph, options.match)
  const ignored = options.ignoreRootName ? 'name' : undefined
  walk.layer(was, now, pathTo('', was), options.depth ?? Number.POSITIVE_INFINITY, ignored)
  return walk.edits
}
