import { importClipboardNodes, type NodeChange } from '@kalka/core'
import type { GUID } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { getNodeOrThrow } from './assert'

/** A layer as Figma copies it, with those inside it. */
export interface Copied {
  id: GUID
  fields: NodeChange
  inside: Copied[]
}

let last = 0

export function copied(
  type: string,
  name: string,
  fields: NodeChange = {},
  ...inside: Copied[]
): Copied {
  last += 1
  const id = { sessionID: 7, localID: last }
  const transform = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
  return { id, fields: { type, name, size: { x: 80, y: 40 }, transform, ...fields }, inside }
}

/** An instance of a copied component, with what it changes in the layers inside. */
export function use(
  { id, fields }: Copied,
  changes: [inside: Copied | GUID, change: NodeChange][] = [],
  look: NodeChange = {}
): Copied {
  const symbolOverrides = changes.map(([target, change]) => ({
    guidPath: { guids: ['id' in target ? target.id : target] },
    ...change
  }))
  return copied('INSTANCE', fields.name ?? '', {
    symbolData: { symbolID: id, ...(symbolOverrides.length > 0 && { symbolOverrides }) },
    ...look
  })
}

function recordsOf({ id, fields, inside }: Copied): NodeChange[] {
  const children = inside.flatMap((child, order) => {
    const [record, ...rest] = recordsOf(child)
    const position = String.fromCharCode('!'.charCodeAt(0) + order)
    return [{ ...record, parentIndex: { guid: id, position } }, ...rest]
  })
  return [{ ...fields, guid: id }, ...children]
}

/** Pastes what was copied from a page, along with what Figma sends that is on no page. */
export function pasteFromFigma(
  page: Copied[],
  { hidden = [], graph = new SceneGraph() }: { hidden?: Copied[]; graph?: SceneGraph } = {}
) {
  const pages = [copied('CANVAS', 'Page', {}, ...page)]
  if (hidden.length > 0)
    pages.push(copied('CANVAS', 'Internal Only Canvas', { internalOnly: true }, ...hidden))
  const nodes = recordsOf(copied('DOCUMENT', 'Document', {}, ...pages))
  const ids = importClipboardNodes({ nodes }, { graph, parentId: graph.getPages()[0].id })
  const pasted = ids.map((id) => getNodeOrThrow(graph, id))
  return { graph, pasted, inside: (node: SceneNode) => graph.getChildren(node.id) }
}
