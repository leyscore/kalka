import { expect, test, type Page } from '@playwright/test'
import * as v from 'valibot'

import { LibraryDesk } from '#tests/helpers/editor/libraries'
import { openEditor } from '#tests/helpers/editor/session'

const ToolReply = v.object({ ok: v.literal(true), result: v.unknown() })

async function callTool(page: Page, name: string, args: Record<string, unknown>) {
  const reply = await page.evaluate(
    (call) =>
      window.kalka?.test?.automation?.('tool', {
        ...call,
        agent: { session: 'fresh-session', kind: 'mcp', client: 'claude-code' }
      }),
    { name, args }
  )
  return v.parse(ToolReply, reply).result
}

/** The computed background colour of the canvas element that holds a layer's text. */
function haloColor(page: Page) {
  return page.evaluate(() => {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe')) {
      const body = frame.contentDocument?.body
      const label = [...(body?.querySelectorAll('*') ?? [])].find(
        (element) => element.textContent === 'Start a project' && element.children.length === 0
      )
      const button = label?.parentElement?.parentElement
      const halo = button?.firstElementChild
      if (halo && frame.contentWindow)
        return frame.contentWindow.getComputedStyle(halo).backgroundColor
    }
    return null
  })
}

test('Kalka Fresh is a built-in library that can be enabled and inserted from Assets', async ({
  page
}) => {
  const editor = await openEditor(page)
  const desk = new LibraryDesk(editor)
  await desk.openManager()
  await expect(desk.row('Kalka Fresh').getByTestId('built-in-library')).toHaveText(
    'Built into Kalka, with credits to its sources'
  )
  await desk.enable('Kalka Fresh')
  await desk.closeManager()
  await page.getByRole('button', { name: 'List view' }).click()
  await desk.insert(desk.assets('Halo button'))

  const inserted = await editor.selected()
  expect(inserted.type).toBe('INSTANCE')
  expect(await desk.sourceOf(inserted)).toBe('kalka-fresh')
  editor.expectNoCrash()
})

test("an agent finds a Fresh component by intent and it takes the document's accent", async ({
  page
}) => {
  await openEditor(page)
  const found = v.parse(
    v.object({ components: v.array(v.object({ asset_key: v.string() })) }),
    await callTool(page, 'search_library_components', { query: 'soft glowing primary button' })
  )
  expect(found.components.map((component) => component.asset_key)).toContain('halo-button')

  const frame = v.parse(
    v.object({ layers: v.array(v.object({ id: v.string() })) }),
    await callTool(page, 'write_html', {
      html: '<section style="width:480px;height:240px;display:flex;align-items:center;justify-content:center"></section>'
    })
  )
  const parent = frame.layers[0]?.id
  await callTool(page, 'insert_library_component', {
    library_id: 'kalka-fresh',
    asset_key: 'halo-button',
    parent_id: parent
  })
  await expect.poll(() => haloColor(page)).toBe('rgb(47, 91, 234)')

  const collection = v.parse(
    v.object({ id: v.string() }),
    await callTool(page, 'create_collection', { name: 'Colors' })
  )
  await callTool(page, 'create_variable', {
    name: 'accent',
    type: 'COLOR',
    collection_id: collection.id,
    value: '#e4572e'
  })
  await expect.poll(() => haloColor(page)).toBe('rgb(228, 87, 46)')
})
