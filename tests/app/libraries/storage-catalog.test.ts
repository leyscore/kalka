import { beforeEach, describe, expect, test } from 'bun:test'

import type { ComponentLibraryRevision } from '@kalka/core/library'
import { getInstanceOverride, setInstanceOverride } from '@kalka/scene-graph'

import { StorageLibraryCatalog } from '@/app/libraries/catalog/storage'

import { LibraryFiles } from '#tests/helpers/library-files'
import { componentsOf, publishKit } from '#tests/helpers/library-kit'

const LATEST = 'kalka/libraries/kit/manifest.json'
const pathOf = ({ manifest }: ComponentLibraryRevision) =>
  `kalka/libraries/kit/revisions/${manifest.revisionId}.json`

let files: LibraryFiles
let catalog: StorageLibraryCatalog
beforeEach(() => {
  files = new LibraryFiles()
  catalog = new StorageLibraryCatalog(files)
})

describe('publishing to a shared storage', () => {
  test('writes the revision first, then the file that names it as the latest', async () => {
    const revision = await publishKit(catalog, componentsOf({ Button: 80 }))
    expect(files.paths).toEqual([pathOf(revision), LATEST])
    expect(await catalog.listLibraries()).toMatchObject([
      { libraryId: 'kit', latestRevisionId: revision.manifest.revisionId, assetCount: 1 }
    ])
    const { manifest, graph } = await catalog.getRevision('kit')
    expect(manifest).toEqual(revision.manifest)
    expect(graph.nodesOfType('COMPONENT')[0].componentKey).toBe('button')
  })

  test('lists libraries by name', async () => {
    for (const name of ['Icons', 'Buttons']) {
      const details = { libraryId: name.toLowerCase(), name }
      await publishKit(catalog, componentsOf({ [name]: 10 }), undefined, details)
    }
    expect((await catalog.listLibraries()).map((library) => library.name)).toEqual([
      'Buttons',
      'Icons'
    ])
  })

  test('refuses a revision made from one that is no longer the latest', async () => {
    await publishKit(catalog, componentsOf({ Button: 80 }))
    for (const seen of ['stale', undefined])
      await expect(publishKit(catalog, componentsOf({ Button: 90 }), seen)).rejects.toThrow(
        'latest revision has changed'
      )
  })

  test('lets one of two people publishing at once through', async () => {
    const { manifest } = await publishKit(catalog, componentsOf({ Button: 80 }))
    // Neither write of the latest file goes through before both people got there.
    const put = files.putObject.bind(files)
    const bothArrived = Promise.withResolvers<boolean>()
    let arrived = 0
    files.putObject = async (path, ...rest) => {
      if (path === LATEST && ++arrived === 2) bothArrived.resolve(true)
      if (path === LATEST) await bothArrived.promise
      return put(path, ...rest)
    }
    const results = await Promise.allSettled(
      [90, 100].map((width) =>
        publishKit(
          new StorageLibraryCatalog(files),
          componentsOf({ Button: width }),
          manifest.revisionId
        )
      )
    )
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
  })

  test('needs a storage that can tell whether the latest file changed', async () => {
    const { manifest } = await publishKit(catalog, componentsOf({ Button: 80 }))
    files.getObjectValue = undefined
    await expect(
      publishKit(catalog, componentsOf({ Button: 90 }), manifest.revisionId)
    ).rejects.toThrow('does not support conditional library publication')
  })

  test('refuses a revision that nobody could open, before anyone is pointed to it', async () => {
    const graph = componentsOf({ Button: 80, Card: 200 })
    const [, card] = graph.nodesOfType('COMPONENT')
    graph.updateNode(card.id, { componentKey: 'button' })
    await expect(publishKit(catalog, graph)).rejects.toThrow('Duplicate')
    expect(files.paths).toEqual([])
  })
})

describe('reading from a shared storage', () => {
  test('gives back what an instance overrides, also when it looks like how files mark values', async () => {
    const graph = componentsOf({ Button: 80 })
    const [button] = graph.nodesOfType('COMPONENT')
    const icon = graph.createNode('COMPONENT', button.id, { name: 'Icon', componentKey: 'icon' })
    const instance = graph.createInstance(icon.id, button.id)
    if (!instance) throw new Error('Expected an instance')
    const lookalikes = {
      pluginData: { $kalkaType: 'kalka/map', entries: [] },
      sharedPluginData: { $bytes: 'ESIz' }
    }
    for (const [field, value] of Object.entries(lookalikes))
      setInstanceOverride(instance.instanceOverrides, instance.id, instance.id, field, value)

    const { manifest } = await publishKit(catalog, graph)
    const read = await catalog.getRevision('kit', manifest.revisionId)
    const [{ id, instanceOverrides }] = read.graph.nodesOfType('INSTANCE')
    expect(instanceOverrides.self).toBeInstanceOf(Map)
    for (const [field, value] of Object.entries(lookalikes))
      expect(getInstanceOverride(instanceOverrides, id, id, field)).toEqual(value)
  })

  test('refuses files that were changed or that make no sense', async () => {
    const revision = await publishKit(catalog, componentsOf({ Button: 80 }))
    const path = pathOf(revision)
    const text = files.readText(path)
    for (const [changed, problem] of [
      [text.replace('Button', 'Fake'), 'hash mismatch'],
      ['{not json', 'Invalid component library revision'],
      [
        JSON.stringify({ manifest: revision.manifest, graph: { nodes: 'none' } }),
        'Invalid component library revision'
      ]
    ]) {
      files.writeText(path, changed)
      await expect(catalog.getRevision('kit', revision.manifest.revisionId)).rejects.toThrow(
        problem
      )
    }
    files.writeText(LATEST, '{}')
    await expect(catalog.listLibraries()).rejects.toThrow('Invalid component library manifest')
  })

  test('refuses a file under the name of another revision, and says when there is none', async () => {
    const revision = await publishKit(catalog, componentsOf({ Button: 80 }))
    files.writeText('kalka/libraries/kit/revisions/other.json', files.readText(pathOf(revision)))
    await expect(catalog.getRevision('kit', 'other')).rejects.toThrow('identity mismatch')
    await expect(catalog.getRevision('kit', 'none')).rejects.toThrow('not found: kit/none')
    await expect(catalog.getRevision('none')).rejects.toThrow('Library not found: none')
  })

  test('refuses images with bytes missing, which no hash covers', async () => {
    const graph = componentsOf({ Button: 80 })
    graph.images.set('logo', new Uint8Array([17, 34, 51]))
    const [{ id }] = graph.nodesOfType('COMPONENT')
    graph.updateNode(id, {
      fills: [
        {
          type: 'IMAGE',
          imageHash: 'logo',
          imageScaleMode: 'FILL',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    })
    const revision = await publishKit(catalog, graph)
    const text = files.readText(pathOf(revision))
    const written = '{"$bytes":"ESIz"}'
    expect(text).toContain(written)
    // Older revisions have images as objects keyed by index.
    const readWith = (image: string) => {
      files.writeText(pathOf(revision), text.replace(written, image))
      return catalog.getRevision('kit', revision.manifest.revisionId)
    }
    expect((await readWith('{"0":17,"1":34,"2":51}')).graph.images.get('logo')).toEqual(
      new Uint8Array([17, 34, 51])
    )
    await expect(readWith('{"0":17,"2":51}')).rejects.toThrow('Invalid component library revision')
  })
})
