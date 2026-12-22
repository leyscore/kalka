import { expect, test } from 'bun:test'

import { applyDocumentMetadata } from '#fig/document/metadata'

import { KALKA_PLUGIN_DATA, KALKA_PLUGIN_ID, SceneGraph } from '@kalka/scene-graph'

const icons = { libraryId: 'icons', revisionId: 'r2' }
const buttons = { libraryId: 'buttons', revisionId: 'r1', enabled: true }

test.each([
  ['all of them', [buttons], [buttons]],
  [
    'one that is not plainly on as off',
    [{ ...icons, enabled: 'yes' }],
    [{ ...icons, enabled: false }]
  ],
  ['those that make sense', [null, { libraryId: 'broken', revisionId: 3 }, buttons], [buttons]],
  ['none when it is no list', buttons, []],
  ['none when it cannot be read', undefined, []]
])('of the libraries saved in a file, a document has %s', (_which, saved, libraries) => {
  const value = saved === undefined ? '{cut short' : JSON.stringify(saved)
  const graph = new SceneGraph()
  const { key } = KALKA_PLUGIN_DATA.enabledLibraries
  applyDocumentMetadata(graph, { pluginData: [{ pluginID: KALKA_PLUGIN_ID, key, value }] })
  expect([...graph.enabledLibraries.values()]).toEqual(libraries)
})
