import { expect, test } from 'bun:test'

import { instanceBeside, written } from '#fig-tests/helpers/occurrences'
import { instanceOf, layer, override } from '#fig-tests/helpers/records'

import { copyStyleRuns } from '@kalka/scene-graph/copy'

/** A face of Inter and a line height, as a record or an override has them. */
const inter = (style: string, pixels: number) => ({
  fontName: { family: 'Inter', style, postscript: '' },
  lineHeight: { value: pixels, units: 'PIXELS' }
})

test('style claims read from a file survive edits to the component, as in Figma', () => {
  const box = layer('RECTANGLE', { cornerRadius: 2, strokeWeight: 1 })
  const label = layer('TEXT', { ...written('Label'), ...inter('Regular', 20) })
  const component = layer('SYMBOL', {}, [box, label])
  const placed = instanceOf(component, {}, [
    override([box], { cornerRadius: 12, strokeWeight: 3 }),
    override([label], inter('Bold', 32))
  ])
  const { graph, componentId, copies, sources } = instanceBeside(component, placed)
  const [rect, text] = sources
  graph.updateNode(rect.id, { cornerRadius: 4, strokeWeight: 2, strokeAlign: 'OUTSIDE' })
  graph.updateNode(text.id, { fontWeight: 300, lineHeight: 24, letterSpacing: 1 })
  graph.syncInstances(componentId)

  expect(copies).toMatchObject([
    { cornerRadius: 12, strokeWeight: 3, strokeAlign: 'OUTSIDE' },
    { fontWeight: 700, lineHeight: 32, letterSpacing: 1 }
  ])
})

test('styled ranges claimed with the characters stay when the component restyles its text', () => {
  const { textData } = written('Hello world')
  const text = layer('TEXT', { fontSize: 12, textData })
  const component = layer('SYMBOL', {}, [text])
  // The claim Figma desktop 126 writes when a script restyles the first word of a copy.
  const firstWord = {
    characterStyleIDs: [1, 1, 1, 1, 1],
    styleOverrideTable: [{ styleID: 1, fontSize: 30 }]
  }
  const placed = instanceOf(component, {}, [
    override([text], { textData: { ...textData, ...firstWord } })
  ])
  const { graph, componentId, child, source } = instanceBeside(component, placed)
  const claimed = copyStyleRuns(child.styleRuns)
  expect(claimed).toEqual([expect.objectContaining({ start: 0, length: 5 })])

  graph.updateNode(source.id, { styleRuns: [{ start: 6, length: 5, style: { fontSize: 8 } }] })
  graph.syncInstances(componentId)
  expect(child.styleRuns).toEqual(claimed)
})
