import { describe, expect, test } from 'bun:test'

import { openTerminal } from '#cli-tests/helpers/terminal'

import { FileSystemLibraryCatalog } from '@kalka/cli/library'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

const folder = openTerminal()
const INDEX = 'libraries.json'
const PHOTO = Uint8Array.of(1, 2, 3)

const catalog = () => new FileSystemLibraryCatalog(folder.dir)

/** Publishes a library of one component. */
function publish(name = 'Design system', look: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  graph.images.set('photo', PHOTO)
  const component = { name: 'Button', componentKey: 'button', ...look }
  graph.createNode('COMPONENT', graph.getPages()[0].id, component)
  return catalog().publishRevision({ libraryId: 'kit', name, graph })
}

const error = (work: Promise<unknown>) => work.then(() => 'no error', String)
const readKit = () => catalog().getRevision('kit')

describe('a folder of component libraries', () => {
  test('gives back what was published', async () => {
    const { manifest } = await publish()
    expect(await catalog().listLibraries()).toMatchObject([{ libraryId: 'kit' }])
    expect((await readKit()).manifest).toEqual(manifest)
    expect(JSON.parse(await folder.text(INDEX))).toHaveLength(1)
  })

  test('keeps the images that components show', async () => {
    const color = { r: 0, g: 0, b: 0, a: 1 }
    await publish('Photos', {
      fills: [{ type: 'IMAGE', imageHash: 'photo', color, opacity: 1, visible: true }]
    })
    expect((await readKit()).graph.images.get('photo')).toEqual(PHOTO)
  })

  test('reads nothing outside of it', async () => {
    expect(await error(catalog().getRevision('../outside'))).toContain('Invalid catalog path')
  })

  test.each(['{invalid', '[{"libraryId":1}]'])('refuses %s as its index', async (index) => {
    await folder.write(INDEX, index)
    expect(await error(catalog().listLibraries())).toContain(
      'Invalid library catalog file libraries.json'
    )
  })

  test('refuses a revision that cannot be read, or that was changed', async () => {
    const { manifest } = await publish()
    const path = `kit/revisions/${manifest.revisionId}.json`
    const stored = await folder.text(path)

    await folder.write(path, JSON.stringify({ manifest, graph: { nodes: 'none' } }))
    expect(await error(readKit())).toContain('Invalid library catalog file')

    const [{ contentHash }] = manifest.assets
    await folder.write(path, stored.replaceAll(contentHash, 'tampered'))
    expect(await error(readKit())).toContain('Component library content hash mismatch')
  })

  test('takes one of two revisions published at the same time', async () => {
    const published = await Promise.allSettled([publish('First'), publish('Second')])
    expect(published.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
    expect(await catalog().listLibraries()).toHaveLength(1)
    expect((await readKit()).manifest.name).toBe('First')
  })
})
