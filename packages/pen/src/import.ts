import { SceneGraph } from '@kalka/scene-graph'

import { parsePenDocument, walkPenNodes, type PenDocument, type PenNode } from './document'
import {
  findCopy,
  inheritComponent,
  matchComponentSizes,
  overrideFields,
  populateInstances
} from './instance'
import { convertNode } from './layer'
import { PenVariables } from './variables'

/** Builds a graph from a document, in steps that each need the layers of the one before. */
class PenImport {
  readonly graph = new SceneGraph()
  private readonly variables: PenVariables
  private readonly reusable = new Map<string, PenNode>()

  constructor(private readonly document: PenDocument) {
    for (const page of this.graph.getPages(true)) this.graph.deleteNode(page.id)
    this.variables = new PenVariables(this.graph, document)
  }

  run(): SceneGraph {
    const { graph, variables } = this
    const { children } = this.document
    const page = graph.addPage(children.at(0)?.name ?? 'Page 1')
    this.addLayers(children, page.id)

    const refs = [...walkPenNodes(children)].filter(({ type }) => type === 'ref')
    for (const ref of refs)
      inheritComponent(graph, ref, this.reusable.get(ref.ref ?? ''), variables)
    populateInstances(graph)
    for (const ref of refs) this.applyDescendants(ref)
    populateInstances(graph)

    // Layers were read under the themes around them; the document opens in the last one, with
    // bound colours as the default mode has them.
    for (const { theme } of walkPenNodes(children)) if (theme) variables.activate(theme)
    this.showDefaultColors()
    matchComponentSizes(graph)
    return graph
  }

  private addLayers(nodes: readonly PenNode[], parentId: string): void {
    for (const node of nodes) this.addLayer(node, parentId)
  }

  private addLayer(node: PenNode, parentId: string): void {
    // A prompt is a note to Pencil's agent, not a part of the design.
    if (node.type === 'prompt') return
    if (node.theme) this.variables.activate(node.theme)
    const container = this.graph.getNode(parentId)?.layoutMode ?? 'NONE'
    const { type, fields } = convertNode(node, container, this.variables)
    const { id } = this.graph.createNode(type, parentId, fields)
    if (node.reusable) this.reusable.set(node.id, node)
    if (node.children) this.addLayers(node.children, id)
  }

  /** Applies what a `ref` changes inside its instance, and adds the layers it puts there. */
  private applyDescendants({ id, descendants = {} }: PenNode): void {
    if (!this.graph.getNode(id)) return
    for (const [layerId, changes] of Object.entries(descendants)) {
      const copy = findCopy(this.graph, id, layerId)
      if (copy) {
        if (changes.children) {
          for (const childId of copy.childIds) this.graph.deleteNode(childId)
          this.addLayers(changes.children, copy.id)
        }
        this.graph.setNodeFieldsRaw(copy.id, overrideFields(copy, changes, this.variables))
      } else if (changes.type && changes.id) {
        this.addLayer({ ...changes, type: changes.type, id: changes.id }, id)
      }
    }
  }

  private showDefaultColors(): void {
    for (const { id, boundVariables, fills, strokes } of this.graph.getAllNodes()) {
      const recolored = <Paint extends object>(field: string, paints: Paint[]) =>
        paints.map((paint, index) => {
          const variableId = boundVariables[`${field}[${index}]`]
          const color = variableId && this.variables.defaultColor(variableId)
          return color ? { ...paint, color } : paint
        })
      if (Object.keys(boundVariables).length === 0) continue
      this.graph.setNodeFieldsRaw(id, {
        fills: recolored('fills', fills),
        strokes: recolored('strokes', strokes)
      })
    }
  }
}

/** Reads the text of a `.pen` file into a graph of its own. */
export function parsePenFile(json: string): SceneGraph {
  return new PenImport(parsePenDocument(json)).run()
}

export async function readPenFile(file: File): Promise<SceneGraph> {
  return parsePenFile(await file.text())
}
