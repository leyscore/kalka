import { expect, test } from 'bun:test'

import { instanceBeside } from '#fig-tests/helpers/occurrences'
import { instanceOf, layer, override } from '#fig-tests/helpers/records'

import type { FigTextLayout, NodeChange } from '@kalka/kiwi/fig/codec'

/** One line laid out `lineHeight` tall, as Figma saved it beside the characters. */
function oneLine(characters: string, lineHeight: number): FigTextLayout & { characters: string } {
  return {
    characters,
    layoutSize: { x: 100, y: lineHeight },
    baselines: [
      {
        firstCharacter: 0,
        endCharacter: characters.length,
        position: { x: 0, y: lineHeight * 0.75 },
        width: 99,
        lineY: 0,
        lineHeight,
        lineAscent: 14
      }
    ]
  }
}

/**
 * A component's text at the font's own line height (Figma's "Auto"), 18px in its face, and an
 * instance that sets another face whose own line height is 21px.
 */
function materialize(lineHeight: NodeChange['lineHeight']) {
  const label = layer('TEXT', {
    lineHeight,
    fontSize: 14,
    fontName: { family: 'Narrow Face', style: 'Medium' },
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textData: oneLine('Message', 18)
  })
  const component = layer('SYMBOL', {}, [label])
  const otherFace = {
    fontName: { family: 'Tall Face', style: 'Medium' },
    textData: oneLine('Branches', 21)
  }
  const placed = instanceOf(component, {}, [override([label], otherFace)])
  const { graph, componentId, source, child } = instanceBeside(component, placed)
  graph.syncInstances(componentId)
  return { source, copy: child }
}

test("an instance's font sets the line height Figma keeps relative to the font", () => {
  const { source, copy } = materialize({ value: 100, units: 'PERCENT' })
  expect(source.lineHeight).toBe(18)
  expect(copy.lineHeight).toBe(21)
})

test('a line height in pixels stays the component’s whatever font the instance sets', () => {
  const { source, copy } = materialize({ value: 18, units: 'PIXELS' })
  expect([source.lineHeight, copy.lineHeight]).toEqual([18, 18])
})
