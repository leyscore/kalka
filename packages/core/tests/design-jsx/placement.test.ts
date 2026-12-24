import { describe, expect, test } from 'bun:test'

import { Canvas } from '#core-tests/helpers/design-jsx'
import { pick } from 'es-toolkit'

import { renderTree, stageJSXPreview, type RenderPlacementInput } from '@kalka/core/design-jsx'
import { FigmaAPI } from '@kalka/core/figma-api'
import { ALL_TOOLS } from '@kalka/core/tools'
import { createStreamingJSXParser } from '@kalka/design-jsx'
import type { SceneGraph } from '@kalka/scene-graph'

const SEEN = ['type', 'name', 'x', 'y', 'width', 'height', 'rotation', 'clipsContent'] as const

/** What shows of a layer and of those in it. */
function picture(graph: SceneGraph, id: string): unknown {
  const layer = graph.getNode(id)
  const inside = graph.getChildren(id).map((child) => picture(graph, child.id))
  return [layer && pick(layer, SEEN), inside]
}

const treeOf = (jsx: string) => {
  const { tree } = createStreamingJSXParser().append(jsx)
  if (!tree) throw new Error('The JSX draws nothing')
  return tree
}

/** A board with a row of two squares, both as wide as their content or of a set size. */
class Board extends Canvas {
  readonly figma = new FigmaAPI(this.graph)

  static async drawn(size: 'hug' | 'fixed' = 'fixed'): Promise<Board> {
    const canvas = new Board()
    const [board, row] =
      size === 'hug' ? ['w="hug" h="hug"', 'w="hug"'] : ['w={360} h={240}', 'w="fill"']
    await canvas.render(`
      <Frame name="Board" x={70} y={90} ${board} flex="col" p={20}>
        <Frame name="Row" ${row} h={100} flex="row" p={16} gap={12}>
          <Rect name="Left" w={40} h={40} />
          <Rect name="Right" w={50} h={40} />
        </Frame>
      </Frame>`)
    return canvas
  }

  get everything() {
    return structuredClone([...this.graph.nodeEntries()])
  }

  names(id: string): string[] {
    return this.graph.getChildren(id).map(({ name }) => name)
  }

  /** What an agent does to draw JSX in the document. */
  async draw(jsx: string, where: RenderPlacementInput = {}): Promise<void> {
    const tool = ALL_TOOLS.find(({ name }) => name === 'render')
    if (!tool) throw new Error('No tool draws JSX')
    await tool.execute(this.figma, { ...where, jsx })
  }

  /**
   * Previews JSX, which must leave the document alone, then draws it, which must give what was
   * previewed.
   */
  async previewAndDraw(jsx: string, where: RenderPlacementInput) {
    const page = this.figma.currentPageId
    const before = this.everything
    const preview = await stageJSXPreview(
      { graph: this.graph, pageId: page },
      { tree: treeOf(jsx), input: where }
    )
    if (!preview) throw new Error('There is no preview')
    expect(this.everything).toEqual(before)

    await this.draw(jsx, where)
    const shown = new Set(preview.nodeIds.map((id) => preview.graph.getNode(id)?.name))
    const layers = this.graph.getChildren(page).filter(({ name }) => shown.has(name))
    expect(layers.map(({ id }) => picture(this.graph, id))).toEqual(
      preview.nodeIds.map((id) => picture(preview.graph, id))
    )
    return preview
  }
}

describe('JSX is drawn where its preview was', () => {
  test('at the end of a row, in the room the others leave', async () => {
    const canvas = await Board.drawn()
    const { id: parent_id } = canvas.named('Row')
    const preview = await canvas.previewAndDraw('<Rect name="New" w="fill" h="fill" />', {
      parent_id
    })
    // The preview takes the place of the board as a whole, for all of it may move.
    expect(preview.replaceId).toBe(canvas.named('Board').id)
    expect(canvas.named('New')).toMatchObject({ x: 130, width: 174, height: 68 })
  })

  test('between two layers', async () => {
    const canvas = await Board.drawn()
    const { id: parent_id } = canvas.named('Row')
    const where = { parent_id, insert_index: 1 }
    await canvas.previewAndDraw('<Rect name="New" w="fill" h={60} />', where)
    expect(canvas.names(parent_id)).toEqual(['Left', 'New', 'Right'])
  })

  test('in place of a layer, whose room it can take', async () => {
    const canvas = await Board.drawn()
    const replace_id = canvas.named('Left').id
    await canvas.previewAndDraw('<Rect name="New" w="fill" h="fill" />', { replace_id })
    expect(canvas.names(canvas.named('Row').id)).toEqual(['New', 'Right'])
    expect(canvas.graph.getNode(replace_id)).toBeUndefined()
  })

  test('in frames that grow with it', async () => {
    const canvas = await Board.drawn('hug')
    const { width } = canvas.named('Board')
    const where = { parent_id: canvas.named('Row').id, insert_index: 1 }
    await canvas.previewAndDraw('<Rect name="New" w={140} h={80} />', where)
    // The new square and one more gap.
    expect(canvas.named('Board').width).toBe(width + 140 + 12)
  })

  test('in a board that is turned and hides what leaves it', async () => {
    const canvas = await Board.drawn()
    canvas.graph.updateNode(canvas.named('Board').id, { rotation: 20, clipsContent: true })
    const parent_id = canvas.named('Row').id
    await canvas.previewAndDraw('<Rect name="New" w={300} h={180} />', { parent_id })
  })

  test('where a replaced board was, unless the agent says otherwise', async () => {
    const canvas = await Board.drawn()
    const jsx = '<Frame name="New" x={999} y={999} w={200} h={160} />'
    await canvas.previewAndDraw(jsx, { replace_id: canvas.named('Board').id, x: 30 })
    expect(canvas.named('New')).toMatchObject({ x: 30, y: 90 })
  })

  test('on the page itself, several layers together', async () => {
    const canvas = await Board.drawn()
    const jsx = '<><Rect name="A" w={40} h={40} /><Rect name="B" w={60} h={60} /></>'
    const preview = await canvas.previewAndDraw(jsx, { insert_index: 0 })

    expect(preview.insertIndex).toBe(0)
    expect(preview.replaceId).toBeUndefined()
    expect(canvas.names(canvas.figma.currentPageId)).toEqual(['A', 'B', 'Board'])
  })
})

test('nothing is drawn in place of a layer that does not exist', async () => {
  const canvas = await Board.drawn()
  const before = canvas.everything
  await expect(canvas.draw('<Rect />', { replace_id: 'gone' })).rejects.toThrow(
    'No layer has the id "gone"'
  )
  expect(canvas.everything).toEqual(before)
})

test('each state of code that is being written can be drawn', async () => {
  const parser = createStreamingJSXParser()
  const pieces = ['<Frame w={400} h={200}>', '<Rect w={20} h={30} />', '<Rect w={40} h={50} />']
  for (const [squares, piece] of pieces.entries()) {
    const { tree } = parser.append(piece)
    if (!tree) throw new Error('Nothing is shown yet')
    const canvas = new Canvas()
    const frame = canvas.at((await renderTree(canvas.graph, tree)).id)
    expect(frame).toMatchObject({ width: 400, height: 200 })
    expect(canvas.inside(frame)).toHaveLength(squares)
  }
})
