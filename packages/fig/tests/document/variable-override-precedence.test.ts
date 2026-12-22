import { beforeAll, expect, test } from 'bun:test'

import { readFixtureArrayBuffer } from '#fig-tests/helpers/fig-fixtures'

import { materializeFigArchive } from '@kalka/fig'
import type { SceneGraph } from '@kalka/scene-graph'

// Text can be set both by a variable and by an instance. The file was drawn in Figma to know which
// of them it shows, and the texts below are those that Figma shows.

let graph: SceneGraph
beforeAll(() => {
  graph = materializeFigArchive(readFixtureArrayBuffer('variable-override-precedence.fig')).graph
})

/** The texts in a layer, however deep. */
function* textsIn(id: string): Generator<string> {
  for (const child of graph.getChildren(id)) {
    if (child.type === 'TEXT') yield child.text
    yield* textsIn(child.id)
  }
}

test.each([
  // The component ties the text to its variable again, over what each instance wrote.
  ['same-literal', 'Button-sm'],
  ['different-literal', 'Button-sm'],
  // This one wrote its text before the variable was put back.
  ['return-to-inherited', 'Button-sm'],
  // The entry of this one names no variable, which lets go of the text.
  ['staged', 'Learn more']
])('"%s" shows "%s"', (name, text) => {
  const found = [...graph.getAllNodes()].find(
    (node) => node.type === 'INSTANCE' && node.name === name
  )
  if (!found) throw new Error(`No instance is named "${name}"`)
  expect(textsIn(found.id).next().value).toBe(text)
})
