import { beforeEach, describe, expect, test } from 'bun:test'

import { registerComponentCatalog } from '@kalka/core/tools'

import { Workbench } from '#tests/helpers/workbench'

type Catalog = Parameters<typeof registerComponentCatalog>[1]

const LIBRARY = { libraryId: 'preferred', revisionId: 'r1' }
const NAME = 'Preferred design system'
const INSERTED = { id: '0:instance', componentId: '0:component' }

/** One enabled library that has a button. */
const catalog: Catalog = {
  listLibraries: async () => {
    const { libraryId, revisionId: latestRevisionId } = LIBRARY
    const publishedAt = '2026-01-01T00:00:00.000Z'
    return [{ libraryId, latestRevisionId, name: NAME, publishedAt, assetCount: 1 }]
  },
  listComponents: async () => {
    const source = { sourceNodeId: 'source', contentHash: 'hash' }
    const button = { key: 'button', name: 'Button', description: 'Reusable action', ...source }
    const asset = { type: 'COMPONENT' as const, ...button }
    return [{ ...LIBRARY, libraryName: NAME, enabled: true, priority: 10, asset }]
  },
  insertComponent: async () => INSERTED
}

describe('components of a library', () => {
  let bench: Workbench
  beforeEach(() => {
    bench = new Workbench()
    registerComponentCatalog(bench.graph, catalog)
  })

  test('come before those of the document', async () => {
    bench.add('COMPONENT', { name: 'Button local' })

    expect(await bench.run('list_libraries')).toMatchObject({ count: 1 })
    expect(await bench.run('get_components', { name: 'button', source: 'all' })).toMatchObject({
      count: 2,
      components: [
        { source: 'library', libraryId: 'preferred', assetKey: 'button' },
        { source: 'document', name: 'Button local' }
      ]
    })
  })

  test('are inserted by the keys of the library and the component', async () => {
    const wanted = { library_id: 'preferred', asset_key: 'button' }
    const variant_values = JSON.stringify({ Size: 'Large' })
    const answer = await bench.run('insert_library_component', { ...wanted, variant_values })
    expect(answer).toEqual(INSERTED)
  })
})
