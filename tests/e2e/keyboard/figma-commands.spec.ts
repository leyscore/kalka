import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test')

function paints() {
  return editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const [id] = store.state.selectedIds
    const node = id ? store.graph.getNode(id) : undefined
    return { fills: node?.fills.length ?? -1, strokes: node?.strokes.length ?? -1 }
  })
}

function layoutGridsShown() {
  return editor.page.evaluate(() => window.kalka?.getStore?.().state.showLayoutGrids !== false)
}

test('Shift+X swaps fill and stroke, Shift+/ and Alt+/ remove them', async () => {
  await editor.canvas.drawRect(120, 120, 120, 90)
  await expect.poll(paints).toEqual({ fills: 1, strokes: 0 })

  await editor.page.keyboard.press('Shift+KeyX')
  await expect.poll(paints).toEqual({ fills: 0, strokes: 1 })

  await editor.page.keyboard.press('Shift+Slash')
  await expect.poll(paints).toEqual({ fills: 0, strokes: 0 })

  await editor.canvas.undo()
  await editor.canvas.undo()
  await expect.poll(paints).toEqual({ fills: 1, strokes: 0 })

  await editor.page.keyboard.press('Alt+Slash')
  await expect.poll(paints).toEqual({ fills: 0, strokes: 0 })
})

/** What each text shortcut leaves a 16 px title at, pressed one after the other. */
const TEXT_SHORTCUTS = [
  { keys: 'Shift+Period', size: 17, decoration: 'NONE' },
  { keys: 'Shift+Comma', size: 16, decoration: 'NONE' },
  { keys: 'Shift+Comma', size: 15, decoration: 'NONE' },
  { keys: 'Shift+KeyX', size: 15, decoration: 'STRIKETHROUGH' }
]

test('shortcuts make the selected text larger, smaller and struck through', async () => {
  const title = await editor.page.evaluateHandle(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('The editor has no document')
    const look = { text: 'Bakery', fontSize: 16, x: 80, y: 60, width: 180, height: 30 }
    const { id } = store.graph.createNode('TEXT', store.state.currentPageId, look)
    store.select([id])
    return { read: () => store.graph.getNode(id) }
  })
  for (const { keys, size, decoration } of TEXT_SHORTCUTS) {
    await editor.page.keyboard.press(`ControlOrMeta+${keys}`)
    await expect
      .poll(() => title.evaluate(({ read }) => [read()?.fontSize, read()?.textDecoration]))
      .toEqual([size, decoration])
  }
})

test('Ctrl+Shift+4 hides and shows layout grids', async () => {
  await expect.poll(layoutGridsShown).toBe(true)
  await editor.page.keyboard.press('Control+Shift+Digit4')
  await expect.poll(layoutGridsShown).toBe(false)
  await editor.page.keyboard.press('Control+Shift+Digit4')
  await expect.poll(layoutGridsShown).toBe(true)
})

test('N and Shift+N select the next and previous top-level frame', async () => {
  const ids = await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const pageId = store.state.currentPageId
    const a = store.graph.createNode('FRAME', pageId, { name: 'A', x: 0, y: 0 })
    const b = store.graph.createNode('FRAME', pageId, { name: 'B', x: 300, y: 0 })
    store.select([a.id])
    return { a: a.id, b: b.id }
  })
  const selected = () =>
    editor.page.evaluate(() => [...(window.kalka?.getStore?.().state.selectedIds ?? [])])

  await editor.page.keyboard.press('Shift+KeyN')
  await expect.poll(selected).toEqual([ids.b])
  await editor.page.keyboard.press('KeyN')
  await expect.poll(selected).toEqual([ids.a])
})

test('Cmd+E flattens the selection into a vector, as in Figma', async () => {
  await editor.canvas.drawRect(120, 120, 120, 90)
  await editor.canvas.drawEllipse(180, 160, 120, 90)
  await editor.canvas.selectAll()
  await editor.page.keyboard.press('ControlOrMeta+KeyE')
  await expect
    .poll(() =>
      editor.page.evaluate(() => {
        const store = window.kalka?.getStore?.()
        if (!store) return null
        return store.graph.getChildren(store.state.currentPageId).map((node) => ({
          type: node.type,
          image: node.fills.some((fill) => fill.type === 'IMAGE')
        }))
      })
    )
    .toEqual([{ type: 'VECTOR', image: false }])
})
