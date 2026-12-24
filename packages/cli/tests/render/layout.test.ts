import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { expectDefined } from '#cli-tests/helpers/assert'
import { canRender } from '#cli-tests/helpers/render-host'
import { openTerminal } from '#cli-tests/helpers/terminal'

import { computeAllLayouts, installLayoutEngine } from '@kalka/core/layout'
import { SceneGraph } from '@kalka/scene-graph'

import { RenderHost } from '#cli/render/host/session'
import { hostLayoutEngine } from '#cli/render/layout'

setDefaultTimeout(60_000)

const kalka = openTerminal()

/** A row whose child is half as wide in the CSS that it keeps, but was saved 100 px wide. */
function drawRow(graph: SceneGraph, page: string): string {
  const row = graph.createNode('FRAME', page, {
    width: 400,
    height: 100,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  const half = { name: 'Half', width: 100, height: 40, style: { width: '50%' } }
  return graph.createNode('FRAME', row.id, half).id
}

function row() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const half = drawRow(graph, page)
  return { graph, page, half, width: () => graph.getNode(half)?.width }
}

/** The width that a command reads for that child. */
async function widthInCommand(env: Record<string, string>): Promise<unknown> {
  const folder = await kalka.document('row', drawRow)
  const read = "return figma.root.findOne(({ name }) => name === 'Half').width"
  return kalka.with(env).json(['eval', folder, '--code', read])
}

describe('without Chromium, a layer keeps the size it was saved with', () => {
  test('here', () => {
    const { graph, width } = row()
    computeAllLayouts(graph)
    expect(width()).toBe(100)
  })

  test('in a command that is told so', async () => {
    expect(await widthInCommand({ KALKA_LAYOUT: 'stored' })).toBe(100)
  })
})

describe.skipIf(!canRender)('Chromium lays out for the CLI', () => {
  const shared = RenderHost.start()
  afterAll(() => shared?.close())

  function inBrowser(work: () => void, host = shared) {
    const uninstall = installLayoutEngine(hostLayoutEngine(expectDefined(host, 'render host')))
    try {
      work()
    } finally {
      uninstall()
    }
  }

  test('a layer by its CSS, and again when that changes', () => {
    const { graph, half, width } = row()
    inBrowser(() => {
      computeAllLayouts(graph)
      expect(width()).toBe(200)
      graph.updateNode(half, { style: { width: '25%' } })
      computeAllLayouts(graph, half)
    })
    expect(width()).toBe(100)
  })

  test('a row that wraps', () => {
    const { graph, page } = row()
    const tiles = graph.createNode('FRAME', page, {
      y: 200,
      width: 250,
      height: 10,
      layoutMode: 'HORIZONTAL',
      layoutWrap: 'WRAP',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'HUG',
      itemSpacing: 10,
      counterAxisSpacing: 10
    })
    for (const name of ['A', 'B', 'C'])
      graph.createNode('FRAME', tiles.id, { name, width: 100, height: 50 })
    inBrowser(() => computeAllLayouts(graph))
    expect(graph.getChildren(tiles.id).map(({ x, y }) => [x, y])).toEqual([
      [0, 0],
      [110, 0],
      [0, 60]
    ])
    // Two rows of 50 and the 10 between them.
    expect(graph.getNode(tiles.id)?.height).toBe(110)
  })

  test('in a command, which starts it', async () => {
    expect(await widthInCommand({})).toBe(200)
  })

  test('nothing once it is gone', () => {
    const own = RenderHost.start()
    own?.close()
    const { graph, width } = row()
    inBrowser(() => computeAllLayouts(graph), own)
    expect(width()).toBe(100)
  })
})
