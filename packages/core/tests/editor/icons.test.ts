import { describe, expect, test } from 'bun:test'

import { getNodeOrThrow } from '#core-tests/helpers/assert'
import { at, box, doAndUndo, frame, stage, type Drawing } from '#core-tests/helpers/stage'

import { parseIconName, type IconProvider } from '@kalka/core/icons'
import { isIconModified, readIcon, SceneGraph } from '@kalka/scene-graph'

import { buildIconData } from '#core/icons/svg'

const RED = { r: 1, g: 0, b: 0, a: 1 }

const SQUARE = '<path fill="currentColor" d="M2 2h20v20H2z"/>'
const LINES = '<path fill="none" stroke="currentColor" d="M4 4h16M4 12h16"/>'

/** Icon sets that are drawn here, so that nothing is fetched. */
const SHAPES: Record<string, string> = {
  'test:square': SQUARE,
  'test:lines': LINES,
  'one:trash-2': SQUARE,
  'one:search': SQUARE,
  'one:sparkle': SQUARE,
  'two:trash': LINES,
  'two:magnifying-glass': LINES
}
const icons: IconProvider = {
  collections: async () => [],
  previews: async () => new Map(),
  browse: async (set) => Object.keys(SHAPES).filter((name) => name.startsWith(`${set}:`)),
  // The one name a search finds that a set does not give the same way.
  search: async (query, { prefix } = {}) => ({
    icons: query === 'search' && prefix === 'two' ? ['two:magnifying-glass'] : [],
    total: 1,
    collections: {}
  }),
  icons: async (names, size) =>
    new Map(
      names.flatMap((name) => {
        const [parsed, body] = [parseIconName(name), SHAPES[name]]
        if (!parsed || !body) return []
        return [
          [
            name,
            buildIconData(
              { body, width: 24, height: 24 },
              { prefix: parsed.prefix, name: parsed.iconName },
              size
            )
          ]
        ]
      })
    )
}

/** A view whose middle is at 200, 175 on the page. */
function desk(drawings: Drawing[] = [], provider = icons) {
  const drawn = stage(drawings, {
    icons: provider,
    getViewportSize: () => ({ width: 1000, height: 800 })
  })
  const { editor, page, select } = drawn
  const { graph } = editor
  Object.assign(editor.state, { panX: 100, panY: 50, zoom: 2 })
  const node = (id: string) => getNodeOrThrow(graph, id)
  return {
    ...drawn,
    graph,
    node,
    insert: async (name = 'test:square', color?: typeof RED) => {
      const id = await editor.insertIcon(name, color)
      if (!id) throw new Error(`${name} was not inserted`)
      return id
    },
    drawnAs: (id: string) => readIcon(node(id))?.name,
    paths: (id: string) => graph.getChildren(id),
    where: (id: string) => {
      const { parentId, x, y } = node(id)
      return [parentId === page ? 'page' : node(parentId ?? '').name, x, y]
    },
    select
  }
}

describe('a new icon', () => {
  test('is selected in the middle of the view, in one step', async () => {
    const { editor, page, graph, insert, drawnAs, paths, where } = desk()
    const id = await insert()
    const look = () => [graph.getNode(page)?.childIds, [...editor.state.selectedIds]]
    expect(look()).toEqual([[id], [id]])
    expect(where(id)).toEqual(['page', 188, 163])
    expect(graph.getNode(id)).toMatchObject({ width: 24, height: 24 })
    editor.undoAction()
    expect(look()).toEqual([[], []])
    editor.redoAction()
    expect(look()).toEqual([[id], [id]])
    expect([drawnAs(id), paths(id).length]).toEqual(['test:square', 1])
  })

  type Way = [string, Drawing, (on: ReturnType<typeof desk>) => void, [number, number]]
  const near = frame('Card', at(100, 100, 400, 400), box('Label', at(10, 10, 50, 20)))
  const ways: Way[] = [
    ['under the middle of the view', near, ({ editor }) => editor.clearSelection(), [88, 63]],
    [
      'being edited',
      near,
      ({ editor, id }) => Object.assign(editor.state, { enteredContainerId: id('Card') }),
      [88, 63]
    ],
    ['of the selected layer', near, ({ select }) => select('Label'), [88, 63]],
    [
      'that is selected, in its middle if it is out of view',
      frame('Card', at(1000, 1000, 200, 100)),
      ({ select }) => select('Card'),
      [88, 38]
    ]
  ]
  test.each(ways)('goes into the frame %s', async (_, card, prepare, [x, y]) => {
    const on = desk([card])
    prepare(on)
    expect(on.where(await on.insert())).toEqual(['Card', x, y])
  })

  test('goes beside a selected icon and not into it', async () => {
    const { page, insert, stack } = desk()
    await insert()
    await insert()
    expect(stack(page)).toHaveLength(2)
  })

  test('must be known', async () => {
    await expect(desk().editor.insertIcon('test:missing')).rejects.toThrow('not found')
  })

  test('is not put in a document opened while it was fetched', async () => {
    const fetched = Promise.withResolvers<true>()
    const slow: IconProvider = {
      ...icons,
      icons: async (...asked) => {
        await fetched.promise
        return icons.icons(...asked)
      }
    }
    const { editor } = desk([], slow)
    const inserting = editor.insertIcon('test:square')
    const opened = new SceneGraph()
    editor.replaceGraph(opened)
    const before = opened.nodeCount
    fetched.resolve(true)
    expect(await inserting).toBeNull()
    expect(opened.nodeCount).toBe(before)
  })
})

describe('another icon in its place', () => {
  test('keeps the place, the order and the colour, both ways', async () => {
    const { editor, page, graph, node, insert, drawnAs, paths, where } = desk()
    const id = await insert('test:square', RED)
    const above = editor.createShape('RECTANGLE', 0, 0, 10, 10)
    const order = () => node(page).childIds
    const before = [drawnAs(id), paths(id).map((path) => path.id)]
    await editor.swapIconGlyph(id, 'test:lines')
    expect([drawnAs(id), node(id).name, ...where(id)]).toEqual([
      'test:lines',
      'lines',
      'page',
      188,
      163
    ])
    expect(paths(id)[0].strokes[0].color).toEqual(RED)
    expect(order()).toEqual([id, above])
    editor.undoAction()
    expect([drawnAs(id), paths(id).map((path) => path.id)]).toEqual(before)
    expect(order()).toEqual([id, above])
    editor.redoAction()
    expect(drawnAs(id)).toBe('test:lines')
    expect(graph.getChildren(page).map((layer) => layer.id)).toEqual([id, above])
  })

  test.each([
    ['square', 'lines'],
    ['Icon / test:square', 'lines'],
    ['Close button', 'Close button']
  ])('a layer named %s is then %s', async (name, renamed) => {
    const { editor, graph, node, insert } = desk()
    const id = await insert()
    expect(node(id).name).toBe('square')
    graph.updateNode(id, { name })
    await editor.swapIconGlyph(id, 'test:lines')
    expect(node(id).name).toBe(renamed)
  })

  test('for a whole set is one step, which tells the icons the other set lacks', async () => {
    const { editor, id: named, select, insert, drawnAs } = desk([frame('Bar', at(0, 0, 400, 400))])
    const ids: string[] = []
    for (const name of ['one:trash-2', 'one:search', 'one:sparkle']) {
      select('Bar')
      ids.push(await insert(name))
    }
    const look = () => ids.map(drawnAs)
    const before = look()
    expect(await editor.swapIconSet([named('Bar')], 'two')).toEqual({
      swapped: 2,
      missing: ['one:sparkle']
    })
    const after = ['two:trash', 'two:magnifying-glass', 'one:sparkle']
    expect(look()).toEqual(after)
    editor.undoAction()
    expect(look()).toEqual(before)
    editor.redoAction()
    expect(look()).toEqual(after)
  })
})

describe('an icon on the page', () => {
  test('takes a colour where it is tinted', async () => {
    const { editor, insert, paths } = desk()
    const id = await insert()
    const colour = () => paths(id)[0].fills[0].color
    expect(colour()).toMatchObject({ r: 0, g: 0, b: 0 })
    expect(doAndUndo(editor, colour, () => editor.setIconColor(id, RED))).toEqual(RED)
  })

  test('is drawn as it was placed again, in its colour, after its layers were edited', async () => {
    const { editor, graph, node, insert, paths } = desk()
    const id = await insert('test:square', RED)
    graph.createNode('RECTANGLE', id, { width: 4, height: 4 })
    const look = () => [isIconModified(graph, node(id)), paths(id).length]
    expect(look()).toEqual([true, 2])
    await editor.resetIcon(id)
    expect(look()).toEqual([false, 1])
    expect(paths(id)[0].fills[0].color).toEqual(RED)
    editor.undoAction()
    expect(look()).toEqual([true, 2])
  })

  test('becomes plain layers when it is detached', async () => {
    const { editor, insert, drawnAs, paths } = desk()
    const id = await insert()
    const look = () => drawnAs(id) ?? 'plain layers'
    expect(doAndUndo(editor, look, () => editor.detachIcon(id))).toBe('plain layers')
    expect(paths(id)).toHaveLength(1)
  })
})
