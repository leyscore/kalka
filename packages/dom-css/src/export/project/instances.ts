import { groupBy } from 'es-toolkit/array'

import {
  behaviourOwner,
  instanceMainComponent,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { shownText } from '../components/uses'
import type { ComponentNames } from './names'
import { childLists } from './nodes'
import { replacePlaces, type Place } from './places'
import type { ProjectComponent, ProjectNode } from './types'
import { unify, type Sample } from './unify'

/** An instance of a component of the document, where a page draws it. */
interface DrawnInstance extends Place {
  owner: SceneNode
  /** Its variant, by property. */
  variant: Record<string, string>
  /** How many instances are inside each other in it. */
  depth: number
}

const instanceAt = (graph: SceneGraph, node: ProjectNode): SceneNode | undefined => {
  const layer = node.type === 'element' && node.layer ? graph.getNode(node.layer) : undefined
  return layer?.type === 'INSTANCE' ? layer : undefined
}

/** Collects the instances some lists draw, and says how deep those are inside each other. */
function collect(graph: SceneGraph, list: ProjectNode[], found: DrawnInstance[]): number {
  let deepest = 0
  for (const node of list) {
    let depth = Math.max(0, ...childLists(node).map((inner) => collect(graph, inner, found)))
    const instance = instanceAt(graph, node)
    const main = instance && instanceMainComponent(graph, instance)
    const owner = main && (behaviourOwner(graph, main) ?? main)
    if (owner) {
      found.push({ list, node, owner, variant: main.componentPropertyValues, depth })
      depth++
    }
    deepest = Math.max(deepest, depth)
  }
  return deepest
}

function sampleOf(graph: SceneGraph, { node, owner, variant }: DrawnInstance): Sample {
  const instance = instanceAt(graph, node)
  const words: Record<string, string> = {}
  for (const { id, name, type } of owner.componentPropertyDefinitions) {
    const text = type === 'TEXT' && instance ? shownText(graph, instance, id) : undefined
    if (text) words[name] = text
  }
  return { node, choices: variant, words }
}

/**
 * Writes the components of the document that the pages use, and has the pages use them. A
 * component comes from how its instances are drawn, so each is drawn again exactly as it was,
 * whatever was changed on it.
 */
export function documentComponents(
  graph: SceneGraph,
  pages: readonly ProjectNode[][],
  names: ComponentNames
): ProjectComponent[] {
  const found: DrawnInstance[] = []
  for (const content of pages) collect(graph, content, found)
  const components: ProjectComponent[] = []
  // Those inside others come first, for the others to use them.
  const byOwner = Object.values(groupBy(found, ({ owner }) => owner.id)).toSorted(
    (a, b) => Math.max(...a.map(({ depth }) => depth)) - Math.max(...b.map(({ depth }) => depth))
  )
  for (const instances of byOwner) {
    // A variant with another tag, such as a link where others are buttons, is a component too.
    const byTag = groupBy(instances, ({ node }) => (node.type === 'element' ? node.tag : ''))
    for (const alike of Object.values(byTag)) {
      const unified = unify(alike.map((instance) => sampleOf(graph, instance)))
      if (!unified) continue
      const name = names.claim(alike[0].owner.name)
      components.push({ name, props: unified.props, tree: [unified.tree] })
      replacePlaces(alike, name, unified)
    }
  }
  return components
}
