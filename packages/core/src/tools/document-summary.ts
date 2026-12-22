import { documentCSSClasses, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { projectMemoryText } from './project'

/** How many names of each kind a summary lists; the rest are counted. */
const MAX_LISTED = 40

export interface DocumentSummary {
  page: { id: string; name: string }
  /** The page's top-level layers, each as `id name widthxheight`. */
  layers: string[]
  selection: string[]
  variables: string[]
  classes: string[]
  components: string[]
  /** The project's brief, rules and decisions as Markdown; absent when nobody wrote any. */
  memory?: string
  note?: string
}

/** A layer on one line, as short as a reader needs to find it again. */
export function layerLine(node: SceneNode): string {
  return `${node.id} ${node.name} ${Math.round(node.width)}x${Math.round(node.height)}`
}

function listed(names: string[]): string[] {
  if (names.length <= MAX_LISTED) return names
  return [...names.slice(0, MAX_LISTED), `… ${names.length - MAX_LISTED} more`]
}

/**
 * What an agent has to know of a document before it designs in it, short enough to come with the
 * design guide: otherwise it asks for the selection, the tree, the variables, the classes, the
 * components and the memory one by one, most often to read that they are empty.
 */
export function documentSummary(
  graph: SceneGraph,
  pageId: string,
  selectedIds: readonly string[]
): DocumentSummary {
  const layers = graph.getChildren(pageId)
  // A set stands for its variants.
  const components = [...graph.nodesOfType('COMPONENT', 'COMPONENT_SET')].filter(
    (node) =>
      !node.internalOnly &&
      (node.type === 'COMPONENT_SET' ||
        graph.getNode(node.parentId ?? '')?.type !== 'COMPONENT_SET')
  )
  const memory = projectMemoryText(graph)
  const summary: DocumentSummary = {
    page: { id: pageId, name: graph.getNode(pageId)?.name ?? '' },
    layers: listed(layers.map(layerLine)),
    selection: listed(
      selectedIds.flatMap((id) => {
        const node = graph.getNode(id)
        return node ? [layerLine(node)] : []
      })
    ),
    variables: listed([...graph.variables.values()].map((variable) => variable.name)),
    classes: listed(documentCSSClasses(graph).map((cssClass) => cssClass.name)),
    components: listed(components.map((node) => `${node.id} ${node.name}`)),
    ...(memory ? { memory } : {})
  }
  const empty =
    layers.length + graph.variables.size + summary.classes.length + components.length === 0
  if (empty && !memory)
    summary.note = 'The page is empty: there is nothing to read before you draw.'
  return summary
}
