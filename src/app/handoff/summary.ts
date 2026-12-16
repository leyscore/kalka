import { compact } from 'es-toolkit'

import { instanceMainComponent, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import {
  prototypeLinks,
  prototypeScreens,
  type ClientLinkTarget
} from '@/app/prototype/share/prototype'

/**
 * What a developer needs to build a page, read from the design: its screens, the components
 * they use and the states of each, and what a click does. The handoff page and its files are
 * written from this (`./markdown.ts`, `./files.ts`).
 */

export interface HandoffScreen {
  id: string
  name: string
  width: number
  height: number
  /** The screen's exported page, relative to the handoff folder. */
  file: string
}

export interface HandoffComponent {
  /** The component, or its set for a variant. */
  name: string
  /** How many times the screens use it. */
  uses: number
  /** The variants the screens use, as `Property=Value` pairs; empty for a plain component. */
  states: string[]
  /** Every variant the set offers, so a developer sees the states not on screen too. */
  allStates: string[]
}

export interface HandoffInteraction {
  screen: string
  layer: string
  target: ClientLinkTarget
  /** The target screen's name, when it goes to one. */
  targetName?: string
}

export interface HandoffSummary {
  pageName: string
  screens: HandoffScreen[]
  components: HandoffComponent[]
  interactions: HandoffInteraction[]
}

/** A file name from a layer's name: lowercase words joined by dashes, unique among `taken`. */
export function fileSlug(name: string, taken: Set<string>): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'screen'
  let slug = base
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
  taken.add(slug)
  return slug
}

/** A variant as its set names it: `State=Hover, Size=L`. */
function variantLabel(node: SceneNode): string {
  return compact(node.name.split(',').map((part) => part.trim())).join(', ')
}

/** The component an instance shows, named by its set for a variant, and the variant. */
function componentOf(
  graph: SceneGraph,
  instance: SceneNode
): { key: string; name: string; set: SceneNode | null; state: string } | null {
  const main = instanceMainComponent(graph, instance)
  if (!main) return null
  const parent = main.parentId ? graph.getNode(main.parentId) : undefined
  const set = parent?.type === 'COMPONENT_SET' ? parent : null
  return {
    key: set?.id ?? main.id,
    name: (set ?? main).name,
    set,
    state: set ? variantLabel(main) : ''
  }
}

export function handoffSummary(graph: SceneGraph, pageId: string): HandoffSummary {
  const nodes = prototypeScreens(graph, pageId)
  const taken = new Set<string>()
  const screens = nodes.map((node) => ({
    id: node.id,
    name: node.name.trim() || node.id,
    width: Math.round(node.width),
    height: Math.round(node.height),
    file: `screens/${fileSlug(node.name, taken)}.html`
  }))
  const names = new Map(screens.map((screen) => [screen.id, screen.name]))

  const components = new Map<string, HandoffComponent & { set: SceneNode | null }>()
  const visit = (node: SceneNode) => {
    if (node.type === 'INSTANCE') {
      const found = componentOf(graph, node)
      if (found) {
        const entry = components.get(found.key) ?? {
          name: found.name,
          uses: 0,
          states: [],
          allStates: [],
          set: found.set
        }
        entry.uses += 1
        if (found.state && !entry.states.includes(found.state)) entry.states.push(found.state)
        components.set(found.key, entry)
      }
    }
    for (const child of graph.getChildren(node.id)) if (child.visible) visit(child)
  }
  nodes.forEach(visit)
  for (const entry of components.values()) {
    entry.states.sort()
    if (entry.set)
      entry.allStates = graph
        .getChildren(entry.set.id)
        .filter((child) => child.type === 'COMPONENT')
        .map(variantLabel)
        .filter((label) => label.length > 0)
  }

  const interactions = prototypeLinks(graph, nodes).map((link) => {
    const interaction: HandoffInteraction = {
      screen: names.get(link.screen) ?? link.screen,
      layer: graph.getNode(link.node)?.name ?? link.node,
      target: link.target
    }
    if (link.target.kind === 'screen') interaction.targetName = names.get(link.target.id)
    return interaction
  })

  return {
    pageName: graph.getNode(pageId)?.name ?? '',
    screens,
    components: [...components.values()]
      .map(({ set: _set, ...component }) => component)
      .toSorted((a, b) => b.uses - a.uses || a.name.localeCompare(b.name)),
    interactions
  }
}
