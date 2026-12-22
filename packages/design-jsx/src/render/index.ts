import { uniq } from 'es-toolkit/array'

import type { SceneGraph } from '@kalka/scene-graph'

import { DESIGN_JSX_SUPPORTED_PROPERTIES } from '../schema'
import { evaluateDesignJSX } from '../source/evaluate'
import { childElements, FRAGMENT, type TreeNode } from '../tree'
import { ComponentFinder } from './components'
import type { RenderOptions } from './options'
import { renderRoots, type RenderResult } from './scene'
import type { DesignJSXServices } from './services'

const SVG_PROPS: ReadonlySet<string> = new Set(['viewBox', 'body'])

/** A warning for each prop nothing reads, over the whole tree. */
function unreadProps(components: ComponentFinder, tree: TreeNode): string[] {
  const isSVG = tree.type === 'svg'
  const unknown = Object.keys(tree.props).filter(
    (prop) => !DESIGN_JSX_SUPPORTED_PROPERTIES.has(prop) && !(isSVG && SVG_PROPS.has(prop))
  )
  // On an instance these may be the component's own properties: `State="On"`, `Title="Hi"`.
  const own = unknown.length > 0 ? components.propertyNames(tree.props) : []
  const warnings = unknown
    .filter((prop) => !own.includes(prop))
    .map((prop) => `Unsupported prop "${prop}" on <${tree.type}> is ignored.`)
  // The shapes in an <svg> have SVG's attributes, not design JSX's.
  if (isSVG) return warnings
  return warnings.concat(childElements(tree).flatMap((child) => unreadProps(components, child)))
}

/** Binds design JSX rendering to an engine. Core does it as `@kalka/core/design-jsx`. */
export function createDesignJSXRenderer<Artwork>(services: DesignJSXServices<Artwork>) {
  /** Draws a tree built with the element functions and returns its first root. */
  async function renderTree(
    graph: SceneGraph,
    tree: TreeNode,
    options?: RenderOptions
  ): Promise<RenderResult> {
    const components = new ComponentFinder(graph)
    const [first] = await renderRoots({ graph, components, services }, tree, options)
    return first
  }

  /** Draws a design JSX string and returns its roots, the first with every warning. */
  async function renderJSX(
    graph: SceneGraph,
    jsx: string,
    options?: RenderOptions
  ): Promise<RenderResult[]> {
    const ignoredOptions: string[] = []
    const elsewhere = await services.evaluate?.(jsx)
    const tree: TreeNode | null = elsewhere
      ? { type: FRAGMENT, props: {}, children: elsewhere }
      : evaluateDesignJSX(jsx, ignoredOptions)
    if (!tree) throw new Error('JSX must return a Figma element (Frame, Text, etc)')

    const components = new ComponentFinder(graph)
    const results = await renderRoots({ graph, components, services }, tree, options)
    // Read once drawn, when a component the same JSX defines has its properties. A helper called
    // in a loop repeats its warnings.
    const warnings = uniq([
      ...unreadProps(components, tree),
      ...ignoredOptions,
      ...(results[0].warnings ?? [])
    ])
    if (warnings.length > 0) results[0].warnings = warnings
    return results
  }

  return { renderJSX, renderTree }
}

export type DesignJSXRenderer = ReturnType<typeof createDesignJSXRenderer>
