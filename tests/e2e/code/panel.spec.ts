import type * as ThemeModule from '@/app/shell/theme'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'
import { CodePanel, layerNamed } from '#tests/helpers/code-panel'
import { editorStore } from '#tests/helpers/editor/store'

const editor = useEditorSetup()
let panel: CodePanel

test.beforeEach(async () => {
  // What the test before drew would come back as unsaved work to recover, over the editor.
  await (await editorStore(editor.page)).evaluate((document) => document.discardRecovery())
  await editor.page.reload()
  await editor.canvas.waitForInit()
  panel = new CodePanel(editor.page)
})

const frame = (name: string) => `<Frame name="${name}" w={320} h={180} fill="#ffffff" />`

const expectLayer = (name: string) =>
  expect.poll(() => layerNamed(editor.page, name)).not.toBeNull()

const expectNoLayer = async (name: string) => expect(await layerNamed(editor.page, name)).toBeNull()

/** The name of what `drawRectangle` draws. */
const DRAWN = 'Rectangle 1'

/** Draws a rectangle, the only layer there is, and selects it. */
const drawRectangle = () => editor.canvas.drawRect(100, 100, 200, 150)

test('inactive Code tab defers JSX generation for large selections', async () => {
  const store = await editorStore(editor.page)
  const took = await store.evaluate(async (document) => {
    const { graph, state } = document
    const frames = Array.from({ length: 50 }, (_, index) => {
      const { id } = graph.createNode('FRAME', state.currentPageId, { name: `Frame ${index}` })
      for (let child = 0; child < 100; child++)
        graph.createNode('RECTANGLE', id, { name: `Child ${child}` })
      return id
    })
    const start = performance.now()
    document.select(frames)
    for (let drawn = 0; drawn < 2; drawn++) await new Promise(requestAnimationFrame)
    return performance.now() - start
  })
  expect(took).toBeLessThan(1000)

  const layersTab = editor.page.getByTestId('left-panel-layers-tab')
  await expect(layersTab).toHaveAttribute('data-state', 'active')
  await panel.open()
  await expect(panel.content).toContainText('Frame')
})

test('desktop exposes one Code panel and one editor', async () => {
  await panel.compose()
  await expect(panel.root).toHaveCount(1)
  await expect(panel.root.locator('.cm-editor')).toHaveCount(1)
  await expect(panel.root.locator('.cm-lineNumbers')).toBeVisible()
})

test('there is no form to import code beside the editor', async () => {
  await panel.compose()
  await expect(panel.root.locator('textarea')).toHaveCount(0)
  await expect(panel.root.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0)
})

test('live previews Design JSX and keeps one undo transaction', async () => {
  await drawRectangle()
  await panel.open()
  for (const name of ['First try', 'Second try']) {
    await panel.content.fill(frame(name))
    await expectLayer(name)
  }

  // Away from the code, one undo takes back all that was typed.
  await editor.page.getByTestId('left-panel-layers-tab').click()
  await editor.canvas.undo()
  await expectLayer(DRAWN)
  await expectNoLayer('Second try')
})

test('Ctrl+Z edits the CodeMirror draft before touching the canvas transaction', async () => {
  await panel.compose()
  const untouched = await panel.text()
  await panel.content.pressSequentially('\n// a thought')
  await expect(panel.content).toContainText('a thought')
  await panel.content.press('Control+z')
  await expect(panel.content).not.toContainText('a thought')
  expect(await panel.text()).toBe(untouched)
})

test('keeps the last valid preview while showing invalid-code diagnostics', async () => {
  await panel.compose()
  await panel.content.fill(frame('Still here'))
  await expectLayer('Still here')
  await panel.content.fill('<Frame>')

  // The message reads on either theme's panel.
  const problem = editor.page.getByTestId('code-panel-error')
  await expect(problem).toBeVisible()
  await expect(problem).toHaveCSS('color', 'rgb(250, 133, 133)')
  await editor.page.evaluate(async (path) => {
    const theme: typeof ThemeModule = await import(/* @vite-ignore */ path)
    theme.useAppTheme().setTheme('light')
  }, '/src/app/shell/theme.ts')
  await expect(problem).toHaveCSS('color', 'rgb(185, 28, 28)')
  await expectLayer('Still here')
})

test('Reset restores generated source and original canvas state', async () => {
  await drawRectangle()
  const original = await layerNamed(editor.page, DRAWN)
  await panel.open()
  await panel.content.fill(frame('Trial'))
  await expectLayer('Trial')

  await expect(editor.page.getByTestId('code-panel-reset').locator('svg')).toHaveCount(1)
  await panel.reset()
  await expect.poll(() => layerNamed(editor.page, DRAWN)).toEqual(original)
  await expect(panel.content).toContainText('Rectangle')
})

test('Reset before debounce cancels the pending preview', async () => {
  await drawRectangle()
  const original = await layerNamed(editor.page, DRAWN)
  await panel.open()
  await panel.content.fill(frame('Too late'))
  await panel.reset()

  // Longer than the preview waits for the typing to stop.
  await editor.page.waitForTimeout(450)
  expect(await layerNamed(editor.page, DRAWN)).toEqual(original)
  await expectNoLayer('Too late')
})

test('switching source formats commits the current live session', async () => {
  await drawRectangle()
  await panel.open()
  await panel.content.fill(frame('Committed'))
  await expectLayer('Committed')
  await panel.show('HTML/CSS')
  await expect(panel.content).toHaveAttribute('aria-label', 'HTML and CSS')

  const store = await editorStore(editor.page)
  await expect.poll(() => store.evaluate(({ undo }) => undo.undoLabel)).toBe('Edit JSX')
  await editor.canvas.undo()
  await expectLayer(DRAWN)
})

test('Tailwind JSX and HTML/CSS are generated read-only in the same editor', async () => {
  await drawRectangle()
  await panel.open()
  for (const source of ['Tailwind JSX', 'HTML/CSS'] as const) {
    await panel.show(source)
    await expect(panel.editor).toHaveCount(1)
    await expect(panel.status).toContainText('Generated, read only')
    // `aria-readonly` rather than disabled: the caret still works, and selects layers.
    await expect(panel.content).toHaveAttribute('aria-readonly', 'true')
  }
})

test('HTML/CSS without a selection asks for one and never replaces the document', async () => {
  await drawRectangle()
  await panel.open('HTML/CSS')
  await expect(panel.content).toContainText('200px')
  const store = await editorStore(editor.page)
  await store.evaluate((document) => document.clearSelection())

  await expect(panel.content).not.toContainText('200px')
  await expect(panel.content).toHaveAttribute('aria-readonly', 'true')
  await expectLayer(DRAWN)
})

test('copy button works and shows confirmation', async () => {
  await panel.compose()
  const copy = editor.page.getByTestId('code-panel-copy')
  await copy.click()
  await expect(copy).toContainText('Copied')
})
