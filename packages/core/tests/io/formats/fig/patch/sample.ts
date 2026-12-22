import { bufferOf, draw, recordsIn } from '#core-tests/helpers/fig/file'
import { add, box, color, solid } from '#core-tests/helpers/sketch'
import { isEqual } from 'es-toolkit/predicate'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import type { NodeChange } from '@kalka/kiwi/fig/codec'
import type { SceneGraph } from '@kalka/scene-graph'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive'

import { named } from '../roundtrip/reopen'

/**
 * Four pages: a frame of three squares beside a dot; a component; two instances of it, the first
 * with a faded body; and a layer painted with a variable.
 */
export const drawSample = () =>
  draw((graph) => {
    const frame = add(graph, 'FRAME', 'Frame', box(0, 0, 200, 200))
    for (const [index, name] of ['A', 'B', 'C'].entries())
      add(graph, 'RECTANGLE', name, box(index * 30, 0, 20, 20), frame)
    add(graph, 'ELLIPSE', 'Dot', box(300, 0, 10, 10))

    const card = add(graph, 'COMPONENT', 'Card', box(0, 0, 100, 40), graph.addPage('Kit'))
    add(graph, 'RECTANGLE', 'Body', box(0, 0, 100, 40), card)
    const screens = graph.addPage('Screens')
    const [faded] = [0, 200].map((x) => graph.createInstance(card.id, screens.id, { x }))
    const [body] = graph.getChildren(faded?.id ?? '')
    graph.updateNode(body.id, { opacity: 0.5 })

    const tokens = graph.createCollection('Tokens')
    const brand = graph.createVariable('brand', 'COLOR', tokens.id, color(1, 0, 0))
    const painted = { ...box(0, 0, 10, 10), fills: [solid(1, 0, 0)] }
    const boundVariables = { 'fills/0/color': brand.id }
    add(graph, 'RECTANGLE', 'Painted', { ...painted, boundVariables }, graph.addPage('Themed'))
  })

/** Opens a file as the app does, with the layers of its first page only. */
export const open = (file: Uint8Array) => parseFigFile(bufferOf(file), { populate: 'first-page' })

export async function saveEdited(file: Uint8Array, edit: (graph: SceneGraph) => void) {
  const graph = await open(file)
  edit(graph)
  return exportFigFile(graph)
}

/** Saves the same edit without the archive, so that every record is written from the document. */
export function saveEditedWhole(file: Uint8Array, edit: (graph: SceneGraph) => void) {
  return saveEdited(file, (graph) => {
    edit(graph)
    releaseFigArchive(graph)
  })
}

/** What saving did to the records of a file. */
export function recordsChanged(before: Uint8Array, after: Uint8Array) {
  const [old, now] = [recordsIn(before), recordsIn(after)]
  const names = (entries: Iterable<[string, NodeChange]>) =>
    [...entries].map(([, { name }]) => name)
  return {
    added: names([...now].filter(([id]) => !old.has(id))),
    removed: names([...old].filter(([id]) => !now.has(id))),
    changed: names([...now].filter(([id, record]) => old.has(id) && !isEqual(old.get(id), record)))
  }
}

export function recordNamed(file: Uint8Array, name: string): [id: string, record: NodeChange] {
  const found = [...recordsIn(file)].filter(([, record]) => record.name === name)
  if (found.length !== 1) throw new Error(`${found.length} records named "${name}"`)
  return found[0]
}

export { named }
