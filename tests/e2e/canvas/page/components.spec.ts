import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { writePage } from '#tests/helpers/written-html'

const PAGE = `<style>
  main { padding: 24px; width: 600px } h2:hover { color: red }
  .row { display: grid; grid-template-columns: 1fr 1fr; gap: 20px }
</style>
<main><h2>Plans</h2><div class="row">
  <kalka-instance component="Button" style="width: 100%"></kalka-instance>
  <kalka-instance component="Button"></kalka-instance>
</div><p>Words below</p></main>`

function call(page: Page, name: string, args: Record<string, unknown>) {
  return page.evaluate(([name, args]) => window.kalka?.test?.automation?.('tool', { name, args }), [
    name,
    args
  ] as const)
}

/** The instances of the document, each with its box and the box, color and words drawn for it. */
function instances(page: Page) {
  return page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    return [...(graph?.getAllNodes() ?? [])]
      .filter((node) => node.type === 'INSTANCE')
      .map((node) => {
        const [element] = [...document.querySelectorAll<HTMLIFrameElement>('iframe')].flatMap(
          (frame) => frame.contentDocument?.querySelector(`[data-kalka-id="${node.id}"]`) ?? []
        )
        const box = element.getBoundingClientRect()
        const view = element.ownerDocument.defaultView
        return {
          layer: [node.x, node.width, node.height].map(Math.round),
          drawn: [
            box.x - (element.parentElement?.getBoundingClientRect().x ?? 0),
            box.width,
            box.height
          ].map(Math.round),
          color: view?.getComputedStyle(element).backgroundColor,
          words: element.textContent
        }
      })
  })
}

function code(page: Page) {
  return page.evaluate(
    () =>
      [...(window.kalka?.getStore?.().graph.getAllNodes() ?? [])].find((node) =>
        node.written?.html.includes('Plans')
      )?.written?.html
  )
}

test('a page that uses a component keeps its code, with the component in it', async ({ page }) => {
  const canvas = await writePage(
    page,
    '<a style="display: inline-flex; padding: 12px 24px; background: #F0B429; color: #111">Start</a>'
  )
  await page.evaluate(async () => {
    const run = (name: string, args: Record<string, unknown>) =>
      window.kalka?.test?.automation?.('tool', { name, args })
    const store = window.kalka?.getStore?.()
    const drawn = () => store?.graph.getChildren(store.graph.getPages()[0].id).at(-1)?.id
    await run('create_component', { id: drawn() })
    await run('rename_node', { id: drawn(), name: 'Button' })
    await run('create_collection', { name: 'Brand' })
    const [collection] = store?.graph.variableCollections.keys() ?? []
    await run('create_variable', {
      name: 'accent',
      type: 'COLOR',
      value: '#F0B429',
      collection_id: collection
    })
    const [accent] = store?.graph.variables.keys() ?? []
    await run('bind_variable', { node_id: drawn(), field: 'fills/0/color', variable_id: accent })
  })
  await call(page, 'write_html', { html: PAGE })
  await canvas.waitForRender()
  const written = await code(page)
  expect(written).toContain('grid-template-columns: 1fr 1fr; gap: 20px')
  expect(written).toContain('h2:hover { color: red }')
  expect(written).not.toContain('kalka-instance')
  const [wide, own] = await instances(page)
  expect(wide).toMatchObject({ color: 'rgb(240, 180, 41)', words: 'Start' })
  expect(wide.drawn).toEqual([0, 290, 44])
  expect(wide.layer).toEqual(wide.drawn)
  expect(own.drawn[0]).toBe(310)
  expect(own.layer).toEqual(own.drawn)

  // The component and its color change, and so do its instances in the page.
  await page.evaluate(async () => {
    const run = (name: string, args: Record<string, unknown>) =>
      window.kalka?.test?.automation?.('tool', { name, args })
    const graph = window.kalka?.getStore?.().graph
    const [accent] = graph?.variables.values() ?? []
    const [mode] = Object.keys(accent.valuesByMode)
    await run('set_variable', { id: accent.id, mode, value: '#107E6D' })
    const text = graph?.nodesOfType('COMPONENT')[0].childIds[0]
    await run('set_text', { id: text, text: 'Start now' })
  })
  await canvas.waitForRender()
  for (const { layer, drawn, color, words } of await instances(page)) {
    expect({ color, words }).toEqual({ color: 'rgb(16, 126, 109)', words: 'Start now' })
    expect(layer).toEqual(drawn)
  }

  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  await canvas.waitForRender()
  expect((await instances(page)).map(({ words }) => words)).toEqual(['Start', 'Start'])
})

test('an instance in a page looks under the pointer as its component does', async ({ page }) => {
  await writePage(
    page,
    `<style>:root { --hot: rgb(200, 0, 0) }
.card { display: inline-flex; padding: 12px; background: white; transition: background .2s }
.card:hover { background: var(--hot) } .card:hover span { color: blue }
.card::before { content: "→" } .card:hover::before { color: red }
.dot { width: 40px; height: 20px } .dot::after { content: "" } .dot:hover::after { content: "+" }
@media (max-width: 600px) { .card { padding: 4px } }</style>
<a class="card"><span>Open</span><i class="dot"></i></a>`
  )
  await page.evaluate(async () => {
    const run = (name: string, args: Record<string, unknown>) =>
      window.kalka?.test?.automation?.('tool', { name, args })
    const store = window.kalka?.getStore?.()
    const drawn = () => store?.graph.getChildren(store.graph.getPages()[0].id).at(-1)?.id
    await run('create_component', { id: drawn() })
    await run('rename_node', { id: drawn(), name: 'Button' })
  })
  await call(page, 'write_html', { html: PAGE })
  const written = await code(page)
  if (!written) throw new Error('The page lost its code')

  // The page as it leaves Kalka, under a real pointer.
  await page.goto('about:blank')
  await page.setContent(written)
  const cards = page.locator('.card')
  await expect(cards).toHaveCount(2)
  for (const card of [cards.first(), cards.last()]) {
    await expect(card).toHaveCSS('background-color', 'rgb(255, 255, 255)')
    await expect(card).toHaveCSS('transition-duration', '0.2s')
    await card.hover()
    await expect(card).toHaveCSS('background-color', 'rgb(200, 0, 0)')
    await expect(card.getByText('Open')).toHaveCSS('color', 'rgb(0, 0, 255)')
    await page.mouse.move(0, 0)
  }
})
