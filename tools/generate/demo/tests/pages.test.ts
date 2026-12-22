import { describe, expect, test } from 'bun:test'

import { drawPages } from '#demo/build'
import { drawControls } from '#demo/document/controls'
import { drawTypography } from '#demo/document/typography'

import { readFigFile } from '@kalka/core/io'
import { populateAllFigPages } from '@kalka/core/io/formats/fig'
import { missingBindings, readBehaviour } from '@kalka/scene-graph'

test('controls keep all of their behaviour in the .fig file', async () => {
  const { bytes } = await drawPages({ Controls: drawControls })
  const graph = await readFigFile(new File([bytes.slice()], 'Controls.fig'))
  populateAllFigPages(graph)

  const kinds: string[] = []
  for (const layer of graph.getAllNodes()) {
    const behaviour = layer.type === 'INSTANCE' ? null : readBehaviour(layer)
    if (!behaviour) continue
    kinds.push(behaviour.kind)
    expect(missingBindings(graph, layer, behaviour)).toEqual([])
  }
  expect(kinds.sort()).toEqual(['button', 'checkbox', 'slider', 'switch', 'tabs', 'textField'])
})

describe('typography', async () => {
  const { graph } = await drawPages({ Typography: drawTypography })
  const layers = [...graph.getAllNodes()]
  const sample = (name: string) =>
    layers.find((layer) => layer.name === name && layer.type === 'TEXT')

  test.each([
    ['Discretionary ligatures / DLIG ON', { DLIG: true }],
    ['Discretionary ligatures / DLIG OFF', { DLIG: false }],
    ['Kerning / KERN OFF', { KERN: false }],
    ['Tabular and proportional figures / TNUM ON · PNUM OFF', { TNUM: true, PNUM: false }]
  ])('%s sets the features of its name', (name, features) => {
    const expected = Object.entries(features).map(([tag, enabled]) => ({ tag, enabled }))
    expect(sample(name)?.fontFeatures).toEqual(expected)
  })

  test.each([
    ['Wavy underline', 'WAVY', 1.6],
    ['Dotted underline', 'DOTTED', 2]
  ] as const)('%s is a decoration of the text', (name, style, thickness) => {
    const layer = sample(name)
    expect(layer).toMatchObject({
      textDecoration: 'UNDERLINE',
      textDecorationStyle: style,
      textDecorationThickness: thickness
    })
    expect(layer?.textDecorationFills.map((fill) => fill.type)).toEqual(['SOLID'])
  })
})
