import { describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { SceneGraph, type StyleRun } from '@kalka/scene-graph'

import { renderNodesToSVG } from '#core/io/formats/svg/export'

const BOLD = { fontWeight: 700 }
const ITALIC = { italic: true }

/** What stands between `<text …>` and `</text>` for a layer with these runs. */
function content(text: string, styleRuns: StyleRun[]): string {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const layer = graph.createNode('TEXT', page, { width: 200, height: 24, text, styleRuns })
  const file = expectDefined(renderNodesToSVG(graph, page, [layer.id]))
  return expectDefined(/<text[^>]*>([^]*)<\/text>/.exec(file)?.[1])
}

const bold = (text: string) => `<tspan font-weight="700">${text}</tspan>`
const italic = (text: string) => `<tspan font-style="italic">${text}</tspan>`

describe('text styled in places', () => {
  test('keeps the characters before, between and after its runs', () => {
    expect(
      content('one two three four', [
        { start: 4, length: 3, style: BOLD },
        { start: 8, length: 5, style: ITALIC }
      ])
    ).toBe(`one ${bold('two')} ${italic('three')} four`)
  })

  test('has no space between runs that touch', () => {
    expect(
      content('halfway', [
        { start: 0, length: 4, style: BOLD },
        { start: 4, length: 3, style: ITALIC }
      ])
    ).toBe(bold('half') + italic('way'))
  })

  test('writes each character once when runs are out of order, overlap, or pass the end', () => {
    expect(
      content('abcdef', [
        { start: 3, length: 9, style: ITALIC },
        { start: 1, length: 3, style: BOLD },
        { start: 2, length: 0, style: ITALIC }
      ])
    ).toBe(`a${bold('bcd')}${italic('ef')}`)
  })

  test('escapes what a run covers and what it does not', () => {
    expect(content('a < b & c', [{ start: 4, length: 3, style: BOLD }])).toBe(
      `a &lt; ${bold('b &amp;')} c`
    )
  })
})
