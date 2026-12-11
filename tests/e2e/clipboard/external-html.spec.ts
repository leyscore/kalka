import { readFileSync } from 'node:fs'

import { fromUint8Array } from 'js-base64'

import { expect, test, useEditorSetup } from '#tests/e2e/fixtures'

const editor = useEditorSetup()

async function paste(type: 'text/html' | 'text/plain', content: string) {
  await editor.page.evaluate(
    ([type, content]) => {
      const data = new DataTransfer()
      data.setData(type, content)
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
    },
    [type, content] as const
  )
}

function pageLayers() {
  return editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const page = store.graph.getNode(store.state.currentPageId)
    return (page?.childIds ?? []).map((id) => store.graph.getNode(id)?.name ?? '')
  })
}

test('HTML copied from a page pastes as editable layers and runs nothing', async () => {
  const before = (await pageLayers()).length
  await paste(
    'text/html',
    '<section style="display:flex;gap:8px;padding:16px;background:#2f5bea"><h1 style="color:white">Hello</h1><img src="x" onerror="window.__pasteRan = true"></section>'
  )
  await expect.poll(async () => (await pageLayers()).length).toBe(before + 1)
  expect(
    await editor.page.evaluate(() => (window as { __pasteRan?: boolean }).__pasteRan)
  ).toBeUndefined()
  const texts = await editor.page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const found: string[] = []
    for (const node of store?.graph.nodes.values() ?? [])
      if (node.type === 'TEXT') found.push(node.text)
    return found
  })
  expect(texts).toContain('Hello')
})

test('HTML source copied as text pastes as layers too', async () => {
  // Pasted onto the page rather than into the section the last paste selected.
  await editor.page.evaluate(() => window.kalka?.getStore?.().clearSelection())
  const before = (await pageLayers()).length
  await paste('text/plain', '<div style="width:120px;height:40px;background:#121214"></div>')
  await expect.poll(async () => (await pageLayers()).length).toBe(before + 1)
})

test('a paste that finds nothing to paste says so', async () => {
  const before = (await pageLayers()).length
  await editor.page.evaluate(() => {
    window.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: new DataTransfer(), bubbles: true })
    )
  })
  await expect(editor.page.locator('[data-slot="toast"]').first()).toBeVisible()
  expect((await pageLayers()).length).toBe(before)
})

test('an element Snapshot copied pastes as an artboard named Desktop, keeping its fonts', async () => {
  await editor.page.evaluate(() => window.kalka?.getStore?.().clearSelection())
  const before = (await pageLayers()).length
  // A font the copy carries as data, as Snapshot writes it: the bytes of a real font file.
  const font = fromUint8Array(readFileSync('public/fonts/inter-3.19/Inter-Regular.woff'))
  const face = `<style>@font-face { font-family: "Snapshot Sans"; src: url(data:font/woff;base64,${font}) format("woff"); }</style>`
  await paste(
    'text/html',
    `${face}<div class="flex flex-col relative" data-kalka-source="https://example.com/" style="width:600px;padding:24px;font-family:'Snapshot Sans'"><p>Hello</p></div>`
  )
  await expect.poll(async () => (await pageLayers()).length).toBe(before + 1)
  expect((await pageLayers()).at(-1)).toBe('Desktop')
  expect(
    await editor.page.evaluate(() => window.kalka?.getStore?.().graph.fonts.has('Snapshot Sans'))
  ).toBe(true)
})
