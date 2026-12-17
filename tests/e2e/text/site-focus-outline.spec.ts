import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup()

/** The outline style of the element being typed in, read in the artboard that holds it. */
function editingOutline() {
  return editor.page.evaluate(() => {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>(
      'iframe[data-kalka-artboard]'
    )) {
      const active = frame.contentDocument?.activeElement
      if (active?.getAttribute('contenteditable') !== 'true') continue
      const view = frame.contentWindow
      if (!view) continue
      return view.getComputedStyle(active).outlineStyle
    }
    return null
  })
}

test("an imported page's focus ring does not frame the text being typed", async () => {
  await editor.page.keyboard.press('t')
  await editor.canvas.click(200, 200)
  await editor.canvas.waitForRender()
  await editor.canvas.waitForTextEditor()

  // What supabase.com ships: a focus ring on every focused element.
  await editor.page.evaluate(() => {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>(
      'iframe[data-kalka-artboard]'
    )) {
      const doc = frame.contentDocument
      if (!doc) continue
      const style = doc.createElement('style')
      style.textContent = '*:focus-visible, *:focus { outline: 2px solid rgb(229, 151, 0); }'
      doc.head.append(style)
    }
  })
  await editor.page.keyboard.type('Hello')

  await expect.poll(editingOutline).toBe('none')
})
