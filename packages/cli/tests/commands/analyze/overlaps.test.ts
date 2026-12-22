import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import type { AnalyzeOverlapsResult } from '@kalka/core/rpc'

import { openTerminal } from '#cli-tests/helpers/terminal'

setDefaultTimeout(60_000)

const kalka = openTerminal()

/** Two pages of two squares, the second over a corner of the first; on page 2, one also sticks out of a card. */
const drawSquares = () =>
  kalka.document('squares.fig', (graph, first) => {
    const second = graph.addPage('Page 2').id
    for (const [page, names] of [
      [first, ['A', 'B']],
      [second, ['C', 'D']]
    ] as const) {
      for (const [index, name] of names.entries()) {
        const box = { x: index * 50, y: index * 50, width: 100, height: 100 }
        graph.createNode('RECTANGLE', page, { name, ...box })
      }
    }
    const third = graph.addPage('Page 3').id
    const card = graph.createNode('FRAME', third, { name: 'Card', width: 40, height: 40 })
    graph.createNode('RECTANGLE', card.id, { name: 'Wide', width: 90, height: 20 })
  })

/** What `kalka analyze overlaps` finds with these options. */
async function find(...options: string[]) {
  const file = await drawSquares()
  const found = await kalka.json(['analyze', 'overlaps', file, ...options])
  return found as AnalyzeOverlapsResult
}

const pairs = ({ overlaps }: AnalyzeOverlapsResult) =>
  overlaps.map(({ nodeA, nodeB }) => [nodeA.name, nodeB.name])

describe('kalka analyze overlaps', () => {
  test.each([
    ['the first page', [], ['A', 'B']],
    ['the page it is given', ['--page', 'Page 2'], ['C', 'D']]
  ])('reads %s only', async (_what, options, pair) => {
    const found = await find(...options)
    expect(pairs(found)).toEqual([pair])
    expect(found.summary).toMatchObject({ overlapCount: 1, totalNodes: 2, analyzedNodes: 2 })
  })

  test('keeps the categories it is asked for', async () => {
    const third = ['--page', 'Page 3', '--category']
    const overflow = await find(...third, 'parent-overflow')
    expect(overflow.overlaps.map(({ category }) => category)).toEqual(['parent-overflow'])
    expect(pairs(await find(...third, 'sibling-overlap'))).toEqual([])
  })

  test('takes a scope in any case', async () => {
    expect(pairs(await find('--scope', 'SAME-PARENT'))).toEqual([['A', 'B']])
  })

  test('prints a summary for people', async () => {
    const printed = await kalka.print(['analyze', 'overlaps', await drawSquares()])
    expect(printed).toContain('Overlaps — 1 found')
    expect(printed).toContain('analyzed nodes')
  })

  test.each([
    ['--scope', 'invalid', 'Invalid scope'],
    ['--severity', 'invalid', 'Invalid severity'],
    ['--category', 'bogus', 'Invalid categories: bogus'],
    ['--min-area', 'abc', '--min-area must be'],
    ['--limit', '0', '--limit must be']
  ])('refuses %s %s', async (option, value, message) => {
    const args = ['analyze', 'overlaps', await drawSquares(), option, value]
    expect(await kalka.refusal(args)).toContain(message)
  })
})
