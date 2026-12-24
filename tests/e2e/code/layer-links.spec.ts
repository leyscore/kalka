import type { Page } from '@playwright/test'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { CodePanel, editLayer, layerNamed } from '#tests/helpers/code-panel'
import { editorStore } from '#tests/helpers/editor/store'

// The Code tab and the canvas show the same layers: code marks its layers, and each side takes
// the other's changes. The scene is a white card holding a small text above a blue swatch.

const editor = useEditorSetup('/?test&no-rulers')
let panel: CodePanel

test.beforeEach(async () => {
  // What the test before drew would come back as unsaved work to recover, over the editor.
  await (await editorStore(editor.page)).evaluate((document) => document.discardRecovery())
  await editor.page.reload()
  await editor.canvas.waitForInit()
  const store = await editorStore(editor.page)
  await store.evaluate((document) => {
    const { graph, state } = document
    const paint = (r: number, g: number, b: number) => [
      { type: 'SOLID' as const, color: { r, g, b, a: 1 }, visible: true, opacity: 1 }
    ]
    const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
    const { id } = graph.createNode('FRAME', state.currentPageId, {
      ...box(80, 80, 320, 160),
      name: 'Card',
      fills: paint(1, 1, 1)
    })
    // At 10 px, the text is one the design check warns about.
    const print = { name: 'Fine print', text: 'Terms apply', fontSize: 10, fills: paint(0, 0, 0) }
    graph.createNode('TEXT', id, { ...box(16, 16, 200, 14), ...print })
    graph.createNode('RECTANGLE', id, {
      ...box(16, 60, 80, 60),
      name: 'Swatch',
      fills: paint(0.2, 0.4, 0.9)
    })
    document.select([id])
    document.requestRender()
  })
  panel = new CodePanel(editor.page)
  await panel.open()
  await expect(panel.tagLine('Swatch')).toBeVisible()
})

/** The names of the layer the code marks on the canvas, and of the one under the pointer. */
async function marks(page: Page) {
  const store = await editorStore(page)
  return store.evaluate(({ graph, state }) => {
    const nameOf = (id: string | null) => (id ? graph.getNode(id)?.name : undefined) ?? null
    return { code: nameOf(state.codeFocusNodeId), pointer: nameOf(state.hoveredNodeId) }
  })
}

const expectMarked = (layer: string | null) =>
  expect.poll(async () => (await marks(editor.page)).code).toBe(layer)

const expectCardSize = (width: number, height: number) =>
  expect.poll(() => layerNamed(editor.page, 'Card')).toMatchObject({ width, height })

async function undo() {
  const store = await editorStore(editor.page)
  await store.evaluate((document) => document.undoAction())
}

/** Moves the swatch under the text, below it in the code, to the other end of the card. */
async function sendSwatchToBack({ addDot = false } = {}) {
  const store = await editorStore(editor.page)
  await store.evaluate((document, withDot) => {
    const { graph } = document
    const swatch = [...graph.getAllNodes()].find(({ name }) => name === 'Swatch')
    if (!swatch?.parentId) throw new Error('The scene has no swatch')
    graph.reorderChild(swatch.id, swatch.parentId, 0)
    if (withDot)
      graph.createNode('ELLIPSE', swatch.parentId, { name: 'Dot', width: 24, height: 24 })
    document.requestRender()
  }, addDot)
}

/** Makes the code a person's own: a comment on top, and a width written as a sum. */
async function writeByHand() {
  await panel.tagLine('Card').click()
  await editor.page.keyboard.press('ControlOrMeta+Home')
  await editor.page.keyboard.type('// Pricing card')
  await editor.page.keyboard.press('Enter')
  await panel.retype('Swatch', '80', '40 * 2')
  await expect(panel.status).toHaveText('Updated live')
}

async function expectHandwritingKept() {
  const code = await panel.text()
  expect(code).toContain('// Pricing card')
  expect(code).toContain('w={40 * 2}')
}

/** The code with the card's own attributes changed, and a height of 170 that shows it applied. */
async function codeWithCard(change: (tag: string) => string = (tag) => tag) {
  const code = await panel.text()
  return code.replace(/<Frame name="Card"[^>]*>/, (tag) => change(tag).replace('{160}', '{170}'))
}

test('the element around the cursor marks its tags and its layer', async () => {
  await panel.putCursorIn('Swatch')
  await expect(panel.activeTags).toHaveText(['Rectangle'])
  await expectMarked('Swatch')

  // An element with content has two tags to mark.
  await panel.putCursorIn('Fine print')
  await expect(panel.activeTags).toHaveText(['Text', 'Text'])
  await expectMarked('Fine print')

  // The pointer marks a layer of its own and leaves the code's alone.
  await editor.canvas.hover(130, 170)
  await expect.poll(() => marks(editor.page)).toEqual({ code: 'Fine print', pointer: 'Swatch' })
  await editor.canvas.waitForRender()
  const area = await editor.canvas.canvas.boundingBox()
  if (!area) throw new Error('The canvas is not on screen')
  const card = { x: area.x + 60, y: area.y + 60, width: 360, height: 200 }
  expect(await editor.page.screenshot({ clip: card })).toMatchSnapshot('code-focus-and-hover.png')

  await panel.leave()
  await expect(panel.activeTags).toHaveCount(0)
  await expectMarked(null)
})

test('design issues are underlined on the property that causes them', async () => {
  await expect(panel.underlined('warning')).toHaveText('size={10}')
})

test('links follow the code after a live edit', async () => {
  await panel.tagLine('Card').click()
  await editor.page.keyboard.press('End')
  await editor.page.keyboard.type(' ')
  await expect(panel.status).toHaveText('Updated live')

  // The preview drew the layers again; the cursor still leads to one that is there.
  await panel.putCursorIn('Swatch')
  await expectMarked('Swatch')
  await expect(panel.underlined('warning')).toHaveText('size={10}')
})

test('code edits update the layers in place', async () => {
  const before = await layerNamed(editor.page, 'Swatch')
  expect(before).not.toBeNull()
  await panel.retype('Swatch', '80', '120')
  await expect.poll(() => layerNamed(editor.page, 'Swatch')).toEqual({ ...before, width: 120 })
})

test('canvas edits patch code a person wrote and keep the rest as written', async () => {
  await writeByHand()
  await editLayer(editor.page, 'Card', { width: 400 })
  await editLayer(editor.page, 'Swatch', { width: 100 })

  await expect(panel.tagLine('Card')).toContainText('w={400}')
  // The sum is the person's: it stays, underlined because the canvas now says otherwise.
  await expectHandwritingKept()
  await expect(panel.underlined('info')).toHaveText('w={40 * 2}')
})

test('layers added or deleted on the canvas are written into the code', async () => {
  await writeByHand()
  const store = await editorStore(editor.page)
  await store.evaluate((document) => {
    const { graph } = document
    const layers = new Map([...graph.getAllNodes()].map(({ id, name }) => [name, id]))
    const place = { x: 200, y: 60, width: 24, height: 24 }
    graph.createNode('ELLIPSE', layers.get('Card') ?? '', { name: 'Dot', ...place })
    graph.deleteNode(layers.get('Fine print') ?? '')
    document.requestRender()
  })

  await expect(panel.tagLine('Dot')).toBeVisible()
  await expect(panel.tagLine('Fine print')).toHaveCount(0)
  await expectHandwritingKept()
  await panel.putCursorIn('Dot')
  await expectMarked('Dot')
})

test('undo reverts a code edit on the canvas and in the code', async () => {
  await panel.retype('Card', '320', '360')
  await expectCardSize(360, 160)
  await editLayer(editor.page, 'Card', { height: 200 })
  await expect(panel.tagLine('Card')).toContainText('h={200}')

  await undo()
  await expect(panel.tagLine('Card')).toContainText('h={160}')
  await undo()
  await expectCardSize(320, 160)
  await expect(panel.tagLine('Card')).toContainText('w={320}')
})

test('a value written under another name is patched under that name', async () => {
  // Design JSX takes `width` for `w` as well.
  await panel.retype('Card', 'w', 'width')
  await expect(panel.status).toHaveText('Updated live')
  await editLayer(editor.page, 'Card', { width: 400 })

  await expect(panel.tagLine('Card')).toContainText('width={400}')
  await expect(panel.tagLine('Card')).not.toContainText(' w={')
})

test('a value written inside style is patched there in its own format', async () => {
  await panel.pasteOver(
    await codeWithCard((tag) => tag.replace('w={320}', "style={{ width: '320px' }}"))
  )
  // Pasted code is linked once its preview applies.
  await expectCardSize(320, 170)
  await editLayer(editor.page, 'Card', { width: 400 })

  await expect(panel.tagLine('Card')).toContainText("style={{ width: '400px' }}")
  await expect(panel.tagLine('Card')).not.toContainText(' w={')
})

test('reordering layers on the canvas moves their elements and keeps them linked', async () => {
  await writeByHand()
  await panel.putCursorIn('Swatch')
  await sendSwatchToBack()

  await expect(panel.content).toHaveText(/name="Swatch".*name="Fine print"/s)
  await expectHandwritingKept()
  // The cursor went along with the element it was in.
  await expect(panel.editor.locator('.cm-activeLine')).toContainText('name="Swatch"')
  await expectMarked('Swatch')
})

test('a reorder that cannot move the code still writes layers added with it', async () => {
  // Only children with lines of their own can change places.
  const code = await codeWithCard()
  await panel.pasteOver(code.replace(/<\/Text>\s*<Rectangle/, '</Text> <Rectangle'))
  await expectCardSize(320, 170)
  await sendSwatchToBack({ addDot: true })

  await expect(panel.tagLine('Dot')).toBeVisible()
  await expect(panel.underlined('info')).toHaveText('Frame')
})

test('a canvas edit right after replacing all the code survives its preview', async () => {
  await panel.pasteOver(await codeWithCard())
  // Too early for the preview, so no line of the code is known to draw the card.
  await editLayer(editor.page, 'Card', { width: 400 })

  await expectCardSize(400, 170)
  await expect(panel.tagLine('Card')).toContainText('w={400}')
  await expect(panel.tagLine('Card')).toContainText('h={170}')
  // Undoing the code leaves the canvas edit, though the preview had to make it again.
  await undo()
  await expectCardSize(400, 160)
})

test('a canvas edit while the code is being drawn is not drawn over', async () => {
  const card = await layerNamed(editor.page, 'Card')
  const store = await editorStore(editor.page)
  const edited = store.evaluate(
    (document, id) =>
      new Promise<void>((resolve) => {
        const status = window.document.querySelector('[data-test-id="code-panel-status"]')
        if (!status) throw new Error('The code panel shows no status')
        const observer = new MutationObserver(() => {
          if (status.textContent?.trim() !== 'Updating…') return
          observer.disconnect()
          document.updateNodeWithUndo(id, { width: 400 }, 'Edit')
          resolve()
        })
        observer.observe(status, { childList: true, characterData: true, subtree: true })
      }),
    card?.id ?? ''
  )
  await panel.retype('Swatch', '80', '90')
  await edited

  await expect.poll(() => layerNamed(editor.page, 'Swatch')).toMatchObject({ width: 90 })
  await expectCardSize(400, 160)
  await expect(panel.tagLine('Card')).toContainText('w={400}')
})

test('a canvas edit while replaced code does not render survives the corrected code', async () => {
  const code = await codeWithCard()
  await panel.pasteOver(`${code}\n<Frame`)
  await expect(panel.status).toHaveText('Preview failed')
  await editLayer(editor.page, 'Card', { width: 400 })
  await panel.pasteOver(code)

  await expectCardSize(400, 170)
  await expect(panel.tagLine('Card')).toContainText('w={400}')
})

test('code follows a value while it is dragged and goes back when the drag is cancelled', async () => {
  const card = await layerNamed(editor.page, 'Card')
  const store = await editorStore(editor.page)
  const drag = await store.evaluateHandle((document) => document.beginNodePreview('Resize'))

  await drag.evaluate((preview, id) => preview.update(id, { width: 360 }), card?.id ?? '')
  await expect(panel.tagLine('Card')).toContainText('w={360}')
  await drag.evaluate((preview) => preview.cancel())
  await expect(panel.tagLine('Card')).toContainText('w={320}')
})
