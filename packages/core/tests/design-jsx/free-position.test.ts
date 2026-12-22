import { afterEach, describe, expect, test } from 'bun:test'

import { stageJSXPreview } from '@kalka/core/design-jsx'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { createStreamingJSXParser } from '@kalka/design-jsx'
import { SceneGraph } from '@kalka/scene-graph'

let graph = new SceneGraph()
afterEach(() => {
  graph = new SceneGraph()
})

/** A page that already has a screen of 100 by 100 in its corner. */
function busyPage() {
  const figma = new FigmaAPI(graph)
  const page = figma.currentPageId
  graph.createNode('FRAME', page, { name: 'Old', width: 100, height: 100 })
  return {
    page,
    /** What an agent does to draw, with no position. */
    async draw(tool: string, input: Record<string, string>) {
      await ALL_TOOLS.find(({ name }) => name === tool)?.execute(figma, input)
    },
    places: () =>
      Object.fromEntries(graph.getChildren(page).map(({ name, x, y }) => [name, [x, y]]))
  }
}

describe('a design drawn with no position in the call', () => {
  test('leaves screens where their JSX puts them, on a page that has some', async () => {
    const { draw, places } = busyPage()
    await draw('render', {
      jsx: `<>
        <Frame name="A" x={500} w={300} h={200} />
        <Frame name="B" x={1000} w={300} h={200} />
        <Frame name="C" x={500} y={700} w={300} h={200} />
      </>`
    })
    expect(places()).toEqual({ Old: [0, 0], A: [500, 0], B: [1000, 0], C: [500, 700] })
  })

  test('leaves one screen where its JSX puts it, even over another', async () => {
    const { draw, places } = busyPage()
    await draw('render', { jsx: '<Frame name="Alone" x={2000} y={40} w={300} h={200} />' })
    await draw('render', { jsx: '<Frame name="Note" x={50} y={50} w={80} h={80} />' })
    expect(places()).toEqual({ Old: [0, 0], Alone: [2000, 40], Note: [50, 50] })
  })

  test('goes beside what is there, in its preview as in the end', async () => {
    const { page, draw, places } = busyPage()
    const jsx = '<Frame name="New" w={300} h={200} />'
    const { tree } = createStreamingJSXParser().append(jsx)
    if (!tree) throw new Error('The JSX draws nothing')
    const preview = await stageJSXPreview({ graph, pageId: page }, { tree, input: {} })
    const [shown] = preview?.renderedIds ?? []
    expect(preview?.graph.getNode(shown)).toMatchObject({ x: 200, y: 0 })
    await draw('render', { jsx })
    expect(places()).toEqual({ Old: [0, 0], New: [200, 0] })
  })

  test.each([
    ['render', (name: string) => ({ jsx: `<Frame name="${name}" w={900} h={400} />` })],
    [
      'write_html',
      (name: string) => ({
        html: `<div data-kalka-name="${name}" style="width: 900px; height: 400px"></div>`
      })
    ]
  ])('keeps pages that several agents draw at once with %s apart', async (tool, input) => {
    const { draw, places } = busyPage()
    await Promise.all(['A', 'B', 'C'].map((name) => draw(tool, input(name))))
    const { Old, ...drawn } = places()
    expect(Old).toEqual([0, 0])
    // Which one is done first depends on the machine; each is 900 wide, right of the one before.
    const lefts = Object.values(drawn)
      .map(([x]) => x)
      .toSorted((a, b) => a - b)
    expect(lefts).toHaveLength(3)
    expect(lefts[0]).toBeGreaterThanOrEqual(100)
    expect(lefts[1] - lefts[0]).toBeGreaterThanOrEqual(900)
    expect(lefts[2] - lefts[1]).toBeGreaterThanOrEqual(900)
  })
})
