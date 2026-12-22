import { expect, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { add, box, color, line, solid } from '#core-tests/helpers/sketch'

import { exportFigFile } from '@kalka/core/io'
import { parseFigBuffer } from '@kalka/fig'
import { SceneGraph } from '@kalka/scene-graph'

async function savedRecords(graph: SceneGraph) {
  const { nodeChanges } = parseFigBuffer(bufferOf(await exportFigFile(graph)))
  return (name: string) => {
    const saved = nodeChanges.find((change) => change.name === name)
    if (!saved) throw new Error(`"${name}" was not saved`)
    return saved
  }
}

test('a fill and a stroke painted with a variable refer to its record', async () => {
  const graph = new SceneGraph()
  const tokens = graph.createCollection('Tokens')
  const brand = graph.createVariable('brand', 'COLOR', tokens.id, color(0.2, 0.4, 0.9))
  const blue = solid(0.2, 0.4, 0.9)
  const boundVariables = { 'fills/0/color': brand.id, 'strokes/0/color': brand.id }
  const painted = { ...box(0, 0, 40, 40), fills: [blue], strokes: [line(1, blue)] }
  add(graph, 'RECTANGLE', 'Painted', { ...painted, boundVariables })

  const saved = await savedRecords(graph)
  const { type, guid } = saved('brand')
  expect(type).toBe('VARIABLE')
  const reference = { value: { alias: { guid } }, dataType: 'ALIAS', resolvedDataType: 'COLOR' }
  const { fillPaints, strokePaints } = saved('Painted')
  expect(fillPaints?.map(({ colorVar }) => colorVar)).toMatchObject([reference])
  expect(strokePaints?.map(({ colorVar }) => colorVar)).toMatchObject([reference])
})

// Figma draws the value stored with a layer until something makes it look the variable up.
test('a layer is saved with the value that its variables have in its own mode', async () => {
  const graph = new SceneGraph()
  const theme = graph.createCollection('Theme')
  const light = theme.defaultModeId
  graph.addMode(theme.id, 'dark', 'Dark')
  const surface = graph.createVariable('surface', 'COLOR', theme.id, color(1, 1, 1))
  const radius = graph.createVariable('radius', 'FLOAT', theme.id, 12)
  surface.valuesByMode.dark = color(0.07, 0.09, 0.15, 0.8)
  radius.valuesByMode.dark = 16
  graph.setDefaultMode(theme.id, 'dark')

  // A document that was not bound in the editor can have other values than its variables.
  const outdated = { ...box(0, 0, 40, 40), cornerRadius: 0, fills: [solid(1, 0, 0)] }
  const cards = Object.entries({ Dark: {}, Light: { [theme.id]: light } }).map(
    ([name, variableModes]) => {
      const card = add(graph, 'FRAME', name, { ...outdated, variableModes })
      graph.bindVariable(card.id, 'fills/0/color', surface.id)
      graph.bindVariable(card.id, 'cornerRadius', radius.id)
      return card
    }
  )

  const saved = await savedRecords(graph)
  const [r, g, b, opacity] = [0.07, 0.09, 0.15, 0.8].map((value) => expect.closeTo(value, 5))
  expect(saved('Dark')).toMatchObject({
    cornerRadius: 16,
    fillPaints: [{ color: { r, g, b, a: 1 }, opacity }]
  })
  expect(saved('Light')).toMatchObject({
    cornerRadius: 12,
    fillPaints: [{ color: color(1, 1, 1), opacity: 1 }]
  })
  // Saving leaves the document itself as it was.
  for (const { id } of cards) {
    const { cornerRadius, fills } = graph.getNode(id) ?? {}
    expect({ cornerRadius, fills }).toMatchObject({ cornerRadius: 0, fills: outdated.fills })
  }
})
