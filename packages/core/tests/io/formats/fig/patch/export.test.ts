import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { bufferOf, draw, recordsIn } from '#core-tests/helpers/fig/file'
import { add, box, color } from '#core-tests/helpers/sketch'
import { deflateSync } from 'fflate'

import { exportFigFile } from '@kalka/core/io'
import { populateAllFigPages, populateFigPage } from '@kalka/core/io/formats/fig'
import { writeFigArchive, parseFigBuffer } from '@kalka/fig'
import { getCompiledSchema, getSchemaBytes, type NodeChange } from '@kalka/kiwi/fig/codec'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { computeImageHash, getSharedStyles, type SceneGraph } from '@kalka/scene-graph'
import { cloneNodeProps } from '@kalka/scene-graph/copy'

import {
  hasPendingReaderPages,
  populateFigInternalPages
} from '#core/kiwi/fig/session/document-state'

import {
  drawSample,
  named,
  open,
  recordNamed,
  recordsChanged,
  saveEdited,
  saveEditedWhole
} from './sample'

setDefaultTimeout(60_000)

type Edit = (graph: SceneGraph) => void

const pageNamed = (graph: SceneGraph, name: string) => {
  const page = graph.getPages().find((candidate) => candidate.name === name)
  if (!page) throw new Error(`No page "${name}"`)
  return page
}

/** Reads the page with this name, which opening the file left out. */
function read(graph: SceneGraph, name: string) {
  const page = pageNamed(graph, name)
  populateFigPage(graph, page.id)
  return graph.getChildren(page.id)
}

describe('saving an edited file', () => {
  const rename: Edit = (graph) => void graph.updateNode(named(graph, 'B').id, { name: 'Renamed' })

  test('writes the record of the edited layer again, and no other', async () => {
    const file = await drawSample()
    const only = { added: [], removed: [], changed: ['Renamed'] }
    expect(recordsChanged(file, await saveEdited(file, rename))).toEqual(only)

    // So it does once every page is read, when the decoded file is let go of.
    const saved = await saveEdited(file, (graph) => {
      populateAllFigPages(graph)
      populateFigInternalPages(graph)
      expect(hasPendingReaderPages(graph)).toBe(false)
      rename(graph)
    })
    expect(recordsChanged(file, saved)).toEqual(only)
  })

  // Figma has no field for it, so it goes with the plugin data.
  test('keeps CSS of a layer that Figma does not know, and all else in its record', async () => {
    const file = await drawSample()
    const saved = await saveEdited(file, (graph) => {
      const { id, style } = named(graph, 'B')
      graph.updateNode(id, { style: { ...style, transition: 'opacity 0.2s' } })
    })

    const [id, { pluginData, ...record }] = recordNamed(saved, 'B')
    const { pluginData: noted, ...before } = recordsIn(file).get(id) ?? {}
    expect(record).toEqual(before)
    expect(pluginData).not.toEqual(noted)
    expect(named(await open(saved), 'B').style.transition).toBe('opacity 0.2s')
  })

  test('finds the record of a layer that no longer knows where it came from', async () => {
    const file = await drawSample()
    // Someone else's copy of a shared document has layers with their ids alone.
    const saved = await saveEdited(file, (graph) => {
      const [page] = graph.getPages()
      for (const { id, source } of [page, ...graph.getChildren(page.id)])
        graph.updateNode(id, { source: { ...structuredClone(source), id: '' } })
    })

    const placed = (records: Map<string, NodeChange>) =>
      new Map([...records].map(([id, { parentIndex }]) => [id, parentIndex]))
    expect(placed(recordsIn(saved))).toEqual(placed(recordsIn(file)))
  })
})

describe('a patched file opens as one written whole does', () => {
  interface Shown {
    drawn: unknown[]
    inside: Shown[]
  }

  /** The layers of each page, without the ids they were given on opening. */
  async function shownIn(file: Uint8Array): Promise<Map<string, Shown[]>> {
    const graph = await open(file)
    populateAllFigPages(graph)
    const inside = (id: string): Shown[] =>
      graph.getChildren(id).map(({ id: child, type, name, ...bounds }) => ({
        drawn: [type, name, bounds.x, bounds.y, bounds.width, bounds.height].map((value) =>
          typeof value === 'number' ? Math.round(value * 100) : value
        ),
        inside: inside(child)
      }))
    return new Map(graph.getPages().map(({ id, name }) => [name, inside(id)]))
  }

  const edits: Record<string, Edit> = {
    'a layer is moved': (graph) => void graph.updateNode(named(graph, 'A').id, { x: 120, y: 90 }),
    'a layer is added between two': (graph) => {
      const frame = named(graph, 'Frame')
      const added = add(graph, 'RECTANGLE', 'New', box(0, 0, 5, 5), frame)
      graph.insertChildAt(added.id, frame.id, 1)
    },
    'a layer comes before the others': (graph) =>
      graph.insertChildAt(named(graph, 'C').id, named(graph, 'Frame').id, 0),
    'a frame is deleted with its layers': (graph) => graph.deleteNode(named(graph, 'Frame').id),
    'a frame is deleted once a layer is out of it': (graph) => {
      graph.reparentNode(named(graph, 'C').id, graph.getPages()[0].id)
      graph.deleteNode(named(graph, 'Frame').id)
    },
    'a layer is pasted, which knows the same record': (graph) => {
      const props = cloneNodeProps(named(graph, 'Dot'), null)
      add(graph, 'ELLIPSE', 'Second dot', { ...props, name: 'Second dot', x: 400 })
    },
    'a component changes, its instances unread': (graph) => {
      read(graph, 'Kit')
      for (const name of ['Body', 'Card']) graph.updateNode(named(graph, name).id, { height: 60 })
    },
    'a component loses a layer, its instances unread': (graph) => {
      read(graph, 'Kit')
      graph.deleteNode(named(graph, 'Body').id)
    },
    'an instance changes a layer of its own': (graph) => {
      const [instance] = read(graph, 'Screens')
      graph.updateNode(instance.childIds[0], { opacity: 0.5, name: 'Own body' })
    },
    'a page is added': (graph) => void graph.addPage('Added')
  }

  test.each(Object.entries(edits))('after %s', async (_what, edit) => {
    const file = await drawSample()
    const [patched, whole] = await Promise.all([
      saveEdited(file, edit),
      saveEditedWhole(file, edit)
    ])
    expect(await shownIn(patched)).toEqual(await shownIn(whole))
  })

  test('with what an edit gave the document itself', async () => {
    const library = { libraryId: 'ds', revisionId: 'two', enabled: true }
    const note = { pluginId: 'probe', key: 'note', value: 'kept' }
    const saved = await saveEdited(await drawSample(), (graph) => {
      graph.enabledLibraries.set('ds', library)
      const pluginData = [...(graph.getNode(graph.rootId)?.pluginData ?? []), note]
      graph.updateNode(graph.rootId, { pluginData })
    })

    const reopened = await open(saved)
    expect(reopened.getNode(reopened.rootId)?.pluginData).toContainEqual(note)
    expect(reopened.enabledLibraries.get('ds')).toEqual(library)
  })
})

describe('what a patched file refers to', () => {
  test('new layers have ids of their own in each copy of a file', async () => {
    const file = await drawSample()
    const copies = [await open(file), await open(file)]
    // Scripts can hold on to the ids of a file, which every copy of it has.
    const [left, right] = copies.map((graph) => {
      expect(named(graph, 'A').id).toBe(named(copies[0], 'A').id)
      return add(graph, 'RECTANGLE', 'Added')
    })
    expect(left.id).not.toBe(right.id)

    for (const [index, { id }] of [left, right].entries()) {
      const saved = await exportFigFile(copies[index])
      expect(recordNamed(saved, 'Added')[0]).toBe(id)
      expect(named(await open(saved), 'Added').source.id).toBe(id)
      // The other pages are in it, though nothing read them.
      expect(hasPendingReaderPages(copies[index])).toBe(true)
      expect(recordsChanged(file, saved).removed).toEqual([])
    }
  })

  test('a new style is a record of the internal page, and the layers there stay', async () => {
    const file = await drawSample()
    let styleId = ''
    const saved = await saveEdited(file, (graph) => {
      const style = add(graph, 'RECTANGLE', 'Brand', {
        sharedStyleType: 'FILL',
        internalOnly: true
      })
      const source = { ...style.source, id: 'style:a1b2c3d4e5f6' }
      graph.setNodeFieldsRaw(style.id, { source })
      graph.updateNode(named(graph, 'A').id, { fillStyleId: source.id })
      styleId = style.id
    })

    const [id, style] = recordNamed(saved, 'Brand')
    expect(id).toBe(styleId)
    const parent = recordsIn(saved).get(
      guidToString(style.parentIndex?.guid ?? { sessionID: 0, localID: 0 })
    )
    expect(parent).toMatchObject({ type: 'CANVAS', internalOnly: true })
    const { changed } = recordsChanged(file, saved)
    for (const name of ['Frame', 'Dot']) expect(changed).not.toContain(name)
    const reopened = await open(saved)
    const { fillStyleId } = named(reopened, 'A')
    const styles = getSharedStyles(reopened, 'fill').filter((shared) => shared.id === fillStyleId)
    expect(styles.map(({ name }) => name)).toEqual(['Brand'])
  })

  test('a new variable takes no record over, even with an id the file uses', async () => {
    const file = await drawSample()
    const [taken] = recordNamed(file, 'Painted')
    const saved = await saveEdited(file, (graph) => {
      const [brand] = graph.variables.values()
      const [tokens] = graph.variableCollections.values()
      graph.addVariable({ ...structuredClone(brand), id: taken, name: 'added' })
      tokens.variableIds.push(taken)
    })

    const kinds = (records: Map<string, NodeChange>) =>
      [...records].map(([id, { type, name }]) => [id, type, name])
    expect(kinds(recordsIn(saved))).toEqual(expect.arrayContaining(kinds(recordsIn(file))))
    expect(recordsChanged(file, saved).added).toEqual(['added'])
  })

  test('a variable has its new value, and still paints the layers of pages not read', async () => {
    const blue = color(0, 0, 1)
    const saved = await saveEdited(await drawSample(), (graph) => {
      const [{ valuesByMode }] = graph.variables.values()
      for (const mode of Object.keys(valuesByMode)) valuesByMode[mode] = blue
    })

    const reopened = await open(saved)
    expect(reopened.variables.size).toBe(1)
    const [painted] = read(reopened, 'Themed')
    const variable = reopened.variables.get(painted.boundVariables['fills/0/color'])
    expect(variable?.name).toBe('brand')
    expect(Object.values(variable?.valuesByMode ?? {})[0]).toEqual(blue)
  })

  test('no instance speaks of a layer its component lost', async () => {
    const file = await drawSample()
    const [bodyId, { guid: body }] = recordNamed(file, 'Body')
    const saved = await saveEdited(file, (graph) => {
      read(graph, 'Kit')
      graph.deleteNode(named(graph, 'Body').id)
    })

    // Instances say where the layers of their component ended up, by the ids of these.
    const speakOfIt = (records: Map<string, NodeChange>) =>
      [...records.values()]
        .filter(({ type }) => type === 'INSTANCE')
        .map((instance) => JSON.stringify(instance).includes(JSON.stringify(body)))
    expect(speakOfIt(recordsIn(file))).toEqual([true, true])
    expect(speakOfIt(recordsIn(saved))).toEqual([false, false])
    expect(recordsIn(saved).has(bodyId)).toBe(false)
  })
})

describe('a file whose images have names Figma cannot read', () => {
  const PHOTO = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 7, 7, 7)
  /** Images are named by the SHA-1 of their bytes; they were not always. */
  const NAME = computeImageHash(PHOTO)
  const OLD_NAME = '0123456789abcdef0123456789abcdef01234567'

  async function drawOldPhotos(): Promise<Uint8Array> {
    const file = await draw((graph) => {
      graph.images.set(NAME, PHOTO)
      for (const [index, name] of ['Left', 'Right'].entries())
        add(graph, 'RECTANGLE', name, {
          ...box(index * 50, 0, 40, 40),
          fills: [
            {
              type: 'IMAGE',
              color: color(0, 0, 0),
              opacity: 1,
              visible: true,
              imageHash: NAME,
              imageScaleMode: 'FILL'
            }
          ]
        })
    })
    const { nodeChanges, thumbnailPNG, metaJSON } = parseFigBuffer(bufferOf(file))
    for (const { fillPaints } of nodeChanges)
      for (const { image } of fillPaints ?? []) if (image) image.hash = Uint8Array.fromHex(OLD_NAME)
    if (!thumbnailPNG) throw new Error('No thumbnail')
    return writeFigArchive({
      schemaDeflated: deflateSync(getSchemaBytes()),
      kiwiData: getCompiledSchema().encodeMessage({
        type: 'NODE_CHANGES',
        sessionID: 0,
        ackID: 0,
        nodeChanges
      }),
      thumbnailPNG,
      metaJSON: metaJSON ?? '{}',
      images: [{ name: `images/${OLD_NAME}`, data: PHOTO }]
    })
  }

  test.each<[string, Edit]>([
    ['as it was opened', () => undefined],
    ['edited', (graph) => void graph.updateNode(named(graph, 'Left').id, { name: 'Renamed' })]
  ])('is saved with them named as it wants, %s', async (_how, edit) => {
    const saved = await saveEdited(await drawOldPhotos(), edit)

    const { nodeChanges, images } = parseFigBuffer(bufferOf(saved))
    const painted = nodeChanges.flatMap(({ fillPaints }) =>
      (fillPaints ?? []).map(({ image }) => image?.hash)
    )
    expect(painted).toEqual([Uint8Array.fromHex(NAME), Uint8Array.fromHex(NAME)])
    expect(images.map(([name]) => name)).toEqual([NAME])
  })
})
