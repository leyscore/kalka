import { sortBy } from 'es-toolkit/array'
import { pick } from 'es-toolkit/object'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { text } from '#core/tools/input'
import { notFound, pageLayers } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

/** A top layer this wide and this high is a screen rather than a loose piece. */
const SCREEN_SIZE = 200

const isComponent = ({ type }: SceneNode) => type === 'COMPONENT' || type === 'COMPONENT_SET'

/** Parts of a component that code would likely take as props, one for each child that has some. */
function propCandidates(graph: SceneGraph, component: SceneNode): string[] {
  return graph.getChildren(component.id).flatMap((child) => {
    const kinds: string[] = []
    if (child.type === 'TEXT' && child.text) kinds.push('text')
    const painted = child.fills.some(({ visible, type }) => visible && type === 'SOLID')
    if (painted && Object.keys(child.boundVariables).length > 0) kinds.push('color')
    if (child.type === 'FRAME' || child.type === 'GROUP') kinds.push('slot')
    return kinds.map((kind) => `${kind}:${child.name}`)
  })
}

function variantNames(graph: SceneGraph, component: SceneNode): string[] {
  if (component.type !== 'COMPONENT_SET') return []
  return graph
    .getChildren(component.id)
    .filter(({ type }) => type === 'COMPONENT')
    .map(({ name }) => name)
}

/** How many instances of each component `layers` hold. */
function countInstances(layers: SceneNode[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const { type, componentId } of layers) {
    if (type !== 'INSTANCE' || !componentId) continue
    counts.set(componentId, (counts.get(componentId) ?? 0) + 1)
  }
  return counts
}

function describeScreen(graph: SceneGraph, screen: SceneNode, components: SceneNode[]) {
  const inside = graph.flattenTree(screen.id).map(({ node }) => node)
  const names = new Map(components.map(({ id, name }) => [id, name]))
  return {
    ...pick(screen, ['id', 'name', 'width', 'height']),
    componentRefs: [...countInstances(inside)].flatMap(([id, count]) => {
      const name = names.get(id)
      return name === undefined ? [] : [{ id, name, count }]
    }),
    topLevelSections: inside.filter(({ type }) => type === 'SECTION').length
  }
}

export const designToComponentMap = defineTool({
  name: 'design_to_component_map',
  description:
    'Map a page for someone about to code it: its components, with their variants, likely props and how often each is used, the screens, and which components every screen needs.',
  execution: RUN.read,
  input: v.strictObject({
    page: v.optional(text('Name of the page to map (default: the current one)'))
  }),
  execute: (figma, args) => {
    if (args.page) {
      const named = figma.root.children.find(({ name }) => name === args.page)
      if (!named) return notFound(args.page, 'Page')
      figma.currentPage = named
    }

    const { graph } = figma
    const layers = pageLayers(figma)
    const onPage = graph.getChildren(figma.currentPageId)
    const found = layers.filter(isComponent)
    const screens = onPage
      .filter((layer) => !isComponent(layer) && layer.type !== 'SECTION')
      .filter(({ width, height }) => width >= SCREEN_SIZE && height >= SCREEN_SIZE)
      .map((screen) => describeScreen(graph, screen, found))

    const instances = countInstances(layers)
    const components = found.map((component) => ({
      ...pick(component, ['id', 'name', 'type', 'width', 'height']),
      variants: variantNames(graph, component),
      instanceCount: instances.get(component.id) ?? 0,
      propCandidates: propCandidates(graph, component),
      usedOnScreens: screens
        .filter(({ componentRefs }) => componentRefs.some(({ id }) => id === component.id))
        .map(({ name }) => name)
    }))

    return {
      componentCount: components.length,
      screenCount: screens.length,
      components: sortBy(components, [({ instanceCount }) => -instanceCount]),
      screens,
      sections: onPage
        .filter(({ type }) => type === 'SECTION')
        .map(({ id, name, childIds }) => ({ id, name, childCount: childIds.length }))
    }
  }
})
