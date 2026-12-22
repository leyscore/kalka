import { beforeAll, expect, test } from 'bun:test'

import { expectDefined, getNodeOrThrow } from '#core-tests/helpers/assert'
import { box, frame, stage } from '#core-tests/helpers/stage'

import { initCodec } from '@kalka/core'
import { buildFigmaClipboardHTML } from '@kalka/core/clipboard'
import { createEditor, type ClipboardImageResolution, type EditorOptions } from '@kalka/core/editor'

beforeAll(initCodec)

// Figma's clipboard names pictures by the hash of their bytes, and leaves the bytes out.
const CAT = 'c'.repeat(40)
const DOG = 'd'.repeat(40)
const BYTES = new Uint8Array([1, 2, 3])

/** Pastes a frame of these pictures into a new document. */
async function pastePictures(
  hashes: string[],
  resolve?: EditorOptions['resolveFigmaClipboardImages']
) {
  const picture = (imageHash: string) => ({
    type: 'IMAGE' as const,
    imageHash,
    imageScaleMode: 'FILL' as const,
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true
  })
  const album = hashes.map((hash) => box('Picture', { fills: [picture(hash)] }))
  const { editor: source, id } = stage([frame('Album', {}, ...album)])
  const copied = await buildFigmaClipboardHTML(
    [getNodeOrThrow(source.graph, id('Album'))],
    source.graph
  )

  const editor = createEditor({ resolveFigmaClipboardImages: resolve })
  const missing: ClipboardImageResolution[] = []
  editor.onEditorEvent('clipboard:images-missing', (told) => missing.push(told))
  return {
    editor,
    missing,
    pasted: editor.pasteFromHTML(expectDefined(copied, 'what was copied')),
    held: () => [...editor.graph.images.keys()]
  }
}

test('pictures are asked for once each, and kept', async () => {
  const asked: unknown[] = []
  const { editor, pasted, missing } = await pastePictures([CAT, CAT], async (...ask) => {
    asked.push(ask)
    return new Map([[CAT, BYTES]])
  })
  await pasted
  expect(asked).toEqual([['kalka', [CAT]]])
  expect(editor.graph.images.get(CAT)).toEqual(BYTES)
  expect(missing).toEqual([])
})

test('the layers are there before their pictures', async () => {
  const asked = Promise.withResolvers<true>()
  const found = Promise.withResolvers<ReadonlyMap<string, Uint8Array>>()
  const { editor, pasted, held } = await pastePictures([CAT], () => {
    asked.resolve(true)
    return found.promise
  })
  await asked.promise
  const [album, ...others] = editor.graph.getChildren(editor.state.currentPageId)
  expect([album.name, others.length]).toEqual(['Album', 0])
  expect([...editor.state.selectedIds]).toEqual([album.id])
  expect(editor.undo.undoLabel).toBe('Paste')
  expect(held()).toEqual([])

  found.resolve(new Map([[CAT, BYTES]]))
  await pasted
  expect(held()).toEqual([CAT])
})

test('the editor tells how many pictures it lacks, and whether it looked for them', async () => {
  const unasked = await pastePictures([CAT])
  await unasked.pasted
  expect(unasked.missing).toEqual([{ total: 1, missing: 1, fetchAttempted: false }])

  const partly = await pastePictures([CAT, DOG], async () => new Map([[CAT, BYTES]]))
  await partly.pasted
  expect(partly.held()).toEqual([CAT])
  expect(partly.missing).toEqual([{ total: 2, missing: 1, fetchAttempted: true }])
})
