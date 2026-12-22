import { expect, test, type Page } from '@playwright/test'

import { waitForDemo } from '#tests/helpers/demo'
import { expectPicture } from '#tests/helpers/editor/picture'
import { boxOf, openEditor } from '#tests/helpers/editor/session'
import { editorStore } from '#tests/helpers/editor/store'

test.use({ viewport: { width: 1200, height: 1300 } })

/** The document the demo is tried on in tests, with one page for each part of the editor. */
const PAGES = [
  ['01 · Components & variables', 'components-and-variables'],
  ['02 · Typography', 'typography'],
  ['03 · Paint & effects', 'paint'],
  ['04 · Controls', 'controls']
] as const

async function openDemo(page: Page) {
  const editor = await openEditor(page, '/demo?fixture&no-chrome&no-rulers')
  await waitForDemo(page)
  return { editor, store: await editorStore(page) }
}

for (const [title, picture] of PAGES) {
  test(`the page ${title} of the demo fits in the window when it opens`, async ({ page }) => {
    const { editor, store } = await openDemo(page)
    const board = await store.evaluate(async (open, name) => {
      const wanted = open.graph.getPages().find((each) => each.name === name)
      if (!wanted) throw new Error(`The demo has no page ${name}`)
      await open.switchPage(wanted.id)
      const [{ x, y, width, height }] = open.graph.getChildren(wanted.id)
      const { zoom, panX, panY } = open.state
      const [left, top] = [x * zoom + panX, y * zoom + panY]
      return { left, top, right: left + width * zoom, bottom: top + height * zoom }
    }, title)

    const canvas = await boxOf(editor.canvas.canvas)
    expect(Math.min(board.left, board.top)).toBeGreaterThanOrEqual(0)
    expect(board.right).toBeLessThanOrEqual(canvas.width)
    expect(board.bottom).toBeLessThanOrEqual(canvas.height)
    await editor.canvas.waitForRender()
    await expectPicture(editor, `demo-${picture}`, { maxDiffPixels: 100 }, [1200, 1300])
    editor.expectNoCrash()
  })
}

test('the demo is one document, open and ready with its four pages', async ({ page }) => {
  const { editor, store } = await openDemo(page)
  const [name, preparation] = await store.evaluate(({ state }) => [
    state.documentName,
    state.preparation
  ])
  expect([name, preparation]).toEqual(['Demo', null])
  expect((await editor.pages()).map((each) => each.name)).toEqual(PAGES.map(([title]) => title))
})

test('in the demo, a change of a color or of a component is undone', async ({ page }) => {
  const { store } = await openDemo(page)

  const accent = await store.evaluateHandle(({ graph }) => {
    // Opening the file gives variables ids of their own, so this one is found by its names.
    const variable = [...graph.variables.values()].find(
      ({ name, collectionId }) =>
        name === 'Accent' &&
        graph.variableCollections.get(collectionId)?.name === 'Announcement / Color'
    )
    const mode = variable && graph.variableCollections.get(variable.collectionId)?.defaultModeId
    if (!variable || !mode) throw new Error('The demo has no accent color')
    return { id: variable.id, mode }
  })
  const color = () =>
    store.evaluate(({ graph }, { id, mode }) => graph.variables.get(id)?.valuesByMode[mode], accent)
  const undo = () => store.evaluate((open) => open.undoAction())

  const teal = { r: 0.05, g: 0.55, b: 0.5, a: 1 }
  const original = await color()
  expect(original).not.toEqual(teal)
  await store.evaluate((open, [{ id, mode }, next]) => open.updateVariableValue(id, mode, next), [
    accent,
    teal
  ] as const)
  expect(await color()).toEqual(teal)
  await undo()
  expect(await color()).toEqual(original)

  /** The headline of the announcement, and what each instance of it says. */
  const announcement = () =>
    store.evaluate(async (open) => {
      const layers = [...open.graph.getAllNodes()]
      const component = layers.find(
        (node) => node.type === 'COMPONENT' && node.name === 'Announcement'
      )
      if (!component) throw new Error('The demo has no announcement')
      await open.loadFontsForNodes([component.id])
      const headlineOf = (id: string) => {
        const content = open.graph.getChildren(id).find(({ name }) => name === 'Content')
        const inside = content ? open.graph.getChildren(content.id) : []
        return inside.find(({ name }) => name === 'Headline')
      }
      const instances = layers.filter(
        (node) => node.componentId === component.id && node.type === 'INSTANCE'
      )
      return {
        headline: headlineOf(component.id)?.id ?? '',
        said: instances.map(({ id }) => headlineOf(id)?.text)
      }
    })

  const { headline, said } = await announcement()
  expect(said).toEqual(['Open studio', 'Open studio'])
  const text = 'Open studio: bring your next idea'
  await store.evaluate(
    (open, [id, next]) => open.updateNodeWithUndo(id, { text: next }, 'Edit demo headline'),
    [headline, text] as const
  )
  expect((await announcement()).said).toEqual([text, text])
  await undo()
  expect((await announcement()).said).toEqual(said)
})

test('people who open the demo find one board of six lessons', async ({ page }) => {
  const editor = await openEditor(page, '/demo?no-chrome&no-rulers')
  await page.waitForFunction(() => {
    const state = window.kalka?.getStore?.()?.state
    return state?.documentName === 'Demo' && state.preparation === null
  })
  expect((await editor.pages()).map(({ name }) => name)).toEqual(['Learn the basics'])

  const [board] = await editor.layers()
  expect(board.name).toBe('Learn the basics')
  const store = await editorStore(page)
  const cards = await store.evaluate(
    ({ graph }, id) =>
      graph.getChildren(id).flatMap((row) => graph.getChildren(row.id).map(({ name }) => name)),
    board.id
  )
  expect(cards.filter((name) => /^0\d /.test(name))).toEqual([
    '01 Select and move',
    '02 Write text',
    '03 Stack with auto layout',
    '04 Read the code',
    '05 Draw with an agent',
    '06 Keep it in a folder'
  ])
  editor.expectNoCrash()
})
