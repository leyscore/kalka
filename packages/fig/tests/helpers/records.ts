import type { DocumentAssemblyOptions } from '#fig/document/assembly'
import { materializeDocument } from '#fig/document/materialize'
import { ExportSession, writeLayer } from '#fig/node-change/index'

import type { GUID, NodeChange, Paint } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'
import type { Color, Matrix } from '@kalka/scene-graph/primitives'

/** A record and the records inside it, before it has a place in a document. */
export interface Layer {
  record: NodeChange & { guid: GUID }
  children: Layer[]
}

let made = 0

/** A record with an ID no other has, so tests name records rather than number them. */
export function layer(type: string, fields: NodeChange = {}, children: Layer[] = []): Layer {
  made += 1
  return {
    record: {
      type,
      name: type,
      size: { x: 100, y: 100 },
      guid: { sessionID: 1, localID: made },
      ...fields
    },
    children
  }
}

const symbolData = ({ record }: Layer, symbolOverrides: object[]) => ({
  symbolID: record.guid,
  symbolOverrides
})

/** An instance of a component, with what it changes inside it. */
export function instanceOf(component: Layer, fields: NodeChange = {}, overrides: object[] = []) {
  return layer('INSTANCE', {
    symbolData: symbolData(component, overrides),
    ...fields
  })
}

/** Changes the layer reached by going through `path`, from the outermost instance in. */
export function override(path: Layer[], fields: object) {
  return { guidPath: { guids: path.map(({ record }) => record.guid) }, ...fields }
}

/** A record's ID as Kalka writes it. */
export const idOf = ({ record: { guid } }: Layer) => `${guid.sessionID}:${guid.localID}`

function* placed({ record, children }: Layer, parent?: GUID, index = 0): Generator<NodeChange> {
  const position = String.fromCharCode(33 + index)
  yield parent ? { ...record, parentIndex: { guid: parent, position } } : record
  for (const [at, child] of children.entries()) yield* placed(child, record.guid, at)
}

/** The records of a document whose first page holds `layers`, apart from those that are pages. */
export function documentOf(layers: Layer[]): NodeChange[] {
  const pages = layers.filter(({ record }) => record.type === 'CANVAS')
  const rest = layers.filter((each) => !pages.includes(each))
  return [...placed(layer('DOCUMENT', {}, [layer('CANVAS', {}, rest), ...pages]))]
}

/** Opens a document made as `documentOf` does. */
export function openLayers(
  layers: Layer[],
  { blobs = [], ...options }: DocumentAssemblyOptions & { blobs?: Uint8Array[] } = {}
) {
  const { graph, sources } = materializeDocument(documentOf(layers), blobs, options)
  /** What a record became, then the layer inside it found by taking each name in turn. */
  const at = (from: Layer, ...names: string[]): SceneNode => {
    let node = graph.getNode(sources.get(idOf(from)) ?? '')
    for (const name of names)
      node = node && graph.getChildren(node.id).find((child) => child.name === name)
    if (!node) throw new Error(`No layer at ${[from.record.name, ...names].join(' / ')}`)
    return node
  }
  const namesIn = (node: SceneNode) => graph.getChildren(node.id).map(({ name }) => name)
  return { graph, at, namesIn }
}

export function solidPaint(
  color: Color,
  extra: Pick<Paint, 'opacity' | 'visible' | 'colorVar'> = {}
) {
  return { type: 'SOLID', color, opacity: 1, visible: true, blendMode: 'NORMAL', ...extra } as const
}

/** A transform that moves, then draws along the axes given. */
export function matrix(x: number, y: number, [m00, m01, m10, m11] = [1, 0, 0, 1]): Matrix {
  return { m00, m01, m02: x, m10, m11, m12: y }
}

export const RED: Color = { r: 1, g: 0, b: 0, a: 1 }
export const BLUE: Color = { r: 0, g: 0, b: 1, a: 1 }

/** The record a layer is written as; `opened` is what Figma's file said when the layer comes from one. */
export function recordFor(
  type: SceneNode['type'],
  fields: Partial<SceneNode>,
  opened?: Partial<NodeChange>
): NodeChange {
  const graph = new SceneGraph()
  const node = graph.createNode(type, graph.getPages()[0].id, fields)
  if (opened) {
    const { source } = node
    const fig = { ...source.fig, rawNodeFields: { ...source.fig.rawNodeFields, ...opened } }
    graph.setNodeFieldsRaw(node.id, {
      source: { ...source, id: '1:2', fig } as SceneNode['source']
    })
  }
  return recordsOf(graph, node.id)[0]
}

/** The records of a layer and of the layers in it. */
export function recordsOf(graph: SceneGraph, id: string): NodeChange[] {
  const node = graph.getNode(id)
  if (!node) throw new Error(`No layer ${id}`)
  return writeLayer(
    new ExportSession(
      graph,
      [],
      { value: 100 },
      {
        fontDigestMap: new Map()
      }
    ),
    node,
    { sessionID: 1, localID: 1 },
    0
  )
}
