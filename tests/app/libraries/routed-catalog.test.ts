import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { LocalLibraryCatalog } from '@/app/libraries/catalog/local'
import { RoutedLibraryCatalog } from '@/app/libraries/catalog/routed'
import { StorageLibraryCatalog } from '@/app/libraries/catalog/storage'

import { LibraryFiles } from '#tests/helpers/library-files'
import { componentsOf, publishKit } from '#tests/helpers/library-kit'

let files: LibraryFiles
let local: LocalLibraryCatalog
let catalog: RoutedLibraryCatalog
beforeEach(() => {
  files = new LibraryFiles()
  local = new LocalLibraryCatalog(`libraries-${crypto.randomUUID()}`)
  catalog = new RoutedLibraryCatalog(local)
  spyOn(console, 'warn').mockImplementation(() => undefined)
})
// A spy left on the console would count what later files warn about.
afterEach(() => mock.restore())

describe('libraries on this device', () => {
  test('are published, listed and read, and refuse a revision made from an old one', async () => {
    const first = await publishKit(catalog, componentsOf({ Button: 80 }))
    const { revisionId } = first.manifest
    await expect(publishKit(catalog, componentsOf({ Button: 90 }))).rejects.toThrow(
      'latest revision has changed'
    )
    const next = await publishKit(catalog, componentsOf({ Button: 90 }), revisionId)
    expect(await catalog.listLibraries()).toMatchObject([
      { libraryId: 'kit', latestRevisionId: next.manifest.revisionId, assetCount: 1 }
    ])
    expect((await catalog.getRevision('kit')).manifest).toEqual(next.manifest)
    expect((await catalog.getRevision('kit', revisionId)).manifest).toEqual(first.manifest)
    await expect(catalog.getRevision('kit', 'none')).rejects.toThrow('not found: kit/none')
    await expect(catalog.getRevision('none')).rejects.toThrow('not found: none/latest')
  })
})

describe('shared libraries', () => {
  beforeEach(() => catalog.useStorage(new StorageLibraryCatalog(files)))

  test('can be used offline once they were read', async () => {
    const { manifest } = await publishKit(catalog, componentsOf({ Button: 80 }))
    files.offline = true
    expect((await catalog.getRevision('kit', manifest.revisionId)).manifest).toEqual(manifest)
    expect(await catalog.listLibraries()).toMatchObject([
      { libraryId: 'kit', latestRevisionId: manifest.revisionId }
    ])
  })

  test('reading an old revision does not make it the latest offline', async () => {
    const first = await publishKit(catalog, componentsOf({ Button: 80 }))
    const next = await publishKit(catalog, componentsOf({ Button: 90 }), first.manifest.revisionId)
    await catalog.getRevision('kit', first.manifest.revisionId)
    files.offline = true
    expect((await catalog.getRevision('kit')).manifest).toEqual(next.manifest)
  })

  test('are not replaced by the copy on this device when someone changed them', async () => {
    const { manifest } = await publishKit(catalog, componentsOf({ Button: 80 }))
    const [path] = files.paths
    files.writeText(path, files.readText(path).replace('Button', 'Fake'))
    await expect(catalog.getRevision('kit', manifest.revisionId)).rejects.toThrow('hash mismatch')
  })

  test('are published and read when this device has no room for a copy', async () => {
    spyOn(local, 'cacheRevision').mockRejectedValue(new Error('QuotaExceededError'))
    const { manifest } = await publishKit(catalog, componentsOf({ Button: 80 }))
    expect((await catalog.getRevision('kit')).manifest).toEqual(manifest)
  })

  test('are left alone once the libraries on this device are picked again', async () => {
    await publishKit(new StorageLibraryCatalog(files), componentsOf({ Button: 80 }))
    expect(catalog.source).toBe('storage')
    catalog.useLocal()
    expect(catalog.source).toBe('local')
    expect(await catalog.listLibraries()).toEqual([])
  })
})
