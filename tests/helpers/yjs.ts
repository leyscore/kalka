import { applyUpdate, encodeStateAsUpdate, type Doc } from 'yjs'

/** Keeps two shared documents alike, from now until the function it gives back is called. */
export function connectYDocs(left: Doc, right: Doc): () => void {
  const wires = [
    { from: left, to: right },
    { from: right, to: left }
  ].map(({ from, to }) => ({ from, to, send: (update: Uint8Array) => applyUpdate(to, update) }))
  for (const { from, send } of wires) from.on('update', send)
  for (const { from, send } of wires) send(encodeStateAsUpdate(from))
  return () => {
    for (const { from, send } of wires) from.off('update', send)
  }
}
