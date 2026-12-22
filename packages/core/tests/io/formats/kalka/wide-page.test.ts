import { expect, spyOn, test } from 'bun:test'

import { writeKalkaFolder } from '@kalka/core/io/formats/kalka'
import { SceneGraph } from '@kalka/scene-graph'

/** How often writing a page with `count` layers on it lists those layers. */
async function pageListings(count: number): Promise<number> {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  for (let index = 0; index < count; index++)
    graph.createNode('RECTANGLE', page, { name: `Layer ${index}`, x: index * 20 })
  const getChildren = spyOn(graph, 'getChildren')
  await writeKalkaFolder(graph)
  return getChildren.mock.calls.filter(([id]) => id === page).length
}

// Listing the page again for each of its layers made a page of 8,000 take 8 seconds to save.
test('writing a page lists its layers as often whether they are few or many', async () => {
  expect(await pageListings(40)).toBe(await pageListings(4))
})
