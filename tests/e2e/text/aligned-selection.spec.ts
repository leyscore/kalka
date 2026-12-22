import { expect, test } from '@playwright/test'

import { place } from '#tests/helpers/editor/layout'
import { useEditor } from '#tests/helpers/editor/session'
import { TextDesk, textLayer } from '#tests/helpers/editor/text'

const editor = useEditor('/')
const desk = new TextDesk(editor)

/** Where the marked letters are inside the text layer being edited. */
function markInLayer() {
  return editor.page.evaluate(() => {
    const pages = [...document.querySelectorAll('iframe')].map((frame) => frame.contentDocument)
    for (const page of pages) {
      const layer = page?.activeElement
      const marked = page?.getSelection()
      if (layer?.getAttribute('contenteditable') !== 'true' || !marked?.rangeCount) continue
      const outer = layer.getBoundingClientRect()
      // The paragraph's own box is as wide as the layer; only the letters' box is narrower.
      const letters = [...marked.getRangeAt(0).getClientRects()].find(
        ({ width }) => width > 0 && width < outer.width
      )
      if (!letters) return null
      return {
        left: letters.left - outer.left,
        top: letters.top - outer.top,
        bottom: letters.bottom - outer.top
      }
    }
    return null
  })
}

// The layer is 220 by 120 and holds one 24 px line.
const cases = [
  { across: 'CENTER', down: 'CENTER', left: 20, top: 35 },
  { across: 'RIGHT', down: 'CENTER', left: 40, top: 35 },
  { across: 'LEFT', down: 'BOTTOM', left: -1, top: 80 }
] as const

for (const { across, down, left, top } of cases) {
  test(`marked letters sit on the text aligned ${across} and ${down}`, async () => {
    const { Aligned } = await editor.arrange([
      textLayer('Aligned', {
        ...place(300, 250, 220, 120),
        fontSize: 24,
        textAlignHorizontal: across,
        textAlignVertical: down
      })
    ])
    await desk.open(Aligned)
    await expect.poll(markInLayer).not.toBeNull()
    const mark = await markInLayer()
    expect(mark?.left).toBeGreaterThan(left)
    expect(mark?.top).toBeGreaterThan(top)
    expect(mark?.bottom).toBeLessThanOrEqual(120)
  })
}
