import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'
import { fromUint8Array } from 'js-base64'

import { emptyBehaviour, SceneGraph, withBehaviour } from '@kalka/scene-graph'

import { expect, test } from '#tests/e2e/fixtures'
import { writePage } from '#tests/helpers/written-html'

/** Presenting a page kept as it was written: whatever changes in it, its own code plays. */

const ORDERS = `<style>
  body { background: #ffffff; color: #101010; font: 16px sans-serif }
  .order:hover { background: #fff0c8 }
  .list { display: grid; grid-template-columns: repeat(3, 1fr) }
  @media (max-width: 600px) { .list { grid-template-columns: 1fr } }
  @media (prefers-color-scheme: dark) { body { background: #09090b; color: #fafafa } }
</style>
<main><h1>Orders</h1><input placeholder="Search">
  <div class="list">
    <div class="order"><p>John Doe</p><b>$49.00</b></div>
    <div class="order"><p>Ann Lee</p><b>$12.50</b></div>
    <div class="order"><p>Bo Chan</p><b>$8.00</b></div>
  </div>
</main>`

/** The screen the page was written as. */
const written = (page: Page) =>
  page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const node = store && [...store.graph.getAllNodes()].find((node) => node.written)
    if (!node) throw new Error('no page was written')
    return node.id
  })

const code = (page: Page) =>
  page.evaluate(() => {
    const nodes = window.kalka?.getStore?.().graph.getAllNodes() ?? []
    return [...nodes].find((node) => node.written)?.written?.html
  })

async function present(page: Page) {
  const id = await written(page)
  await page.evaluate((startId) => window.kalka?.getStore?.().startPlay({ startId }), id)
  const shown = page.locator(`[data-present-frame="${id}"]`)
  await expect(shown.locator('html')).toHaveCount(1)
  return shown
}

/** The layer of an element of the page, by the words in it or the name it has. */
const layer = (page: Page, named: string) =>
  page.evaluate((named) => {
    const nodes = window.kalka?.getStore?.().graph.getAllNodes() ?? []
    const node = [...nodes].find(({ name, text }) => text === named || name === named)
    if (!node) throw new Error(`nothing is ${named}`)
    return node.id
  }, named)

test('a page is seen as each person sees it, from its own code', async ({ page }) => {
  await writePage(page, ORDERS)
  const before = await code(page)
  const shown = await present(page)
  const order = shown.locator('.order').first()
  const list = shown.locator('.list')
  const columns = () =>
    list.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  await expect(order).toContainText('John Doe')
  expect(await columns()).toBe(3)

  const viewAs = page.locator('[data-property="preview-persona"]')
  await viewAs.getByText('New', { exact: false }).first().click()
  await expect(order).toBeHidden()
  await expect(shown.locator('html')).toHaveCount(1)

  await viewAs.getByText('Dark', { exact: false }).click()
  await expect(shown.locator('body')).toHaveCSS('background-color', 'rgb(9, 9, 11)')
  await expect(order).toBeVisible()
  await order.hover()
  await expect(order).toHaveCSS('background-color', 'rgb(255, 240, 200)')

  await viewAs.getByText('Mobile', { exact: false }).click()
  await expect(shown.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect.poll(columns).toBe(1)
  // It is as wide as the phone, not as what is in it.
  expect(await list.evaluate((element) => (element as HTMLElement).offsetWidth)).toBe(393)
  expect(await code(page)).toBe(before)
})

test('a variable the prototype sets changes the page in place', async ({ page }) => {
  await writePage(page, ORDERS)
  const button = await layer(page, 'Orders')
  const name = await layer(page, 'Ann Lee')
  await page.evaluate(
    ({ button, name }) => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('no store')
      const { graph } = store
      const collection = graph.createCollection('State')
      const who = graph.createVariable('who', 'STRING', collection.id, 'Ann Lee')
      graph.bindVariable(name, 'text', who.id)
      store.setReactions(button, [
        {
          trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] },
          actions: [
            {
              type: 'SET_VARIABLE',
              variableId: who.id,
              value: {
                type: 'EXPRESSION',
                operator: 'ADDITION',
                operands: [
                  { type: 'VALUE', value: 'Zoe ' },
                  { type: 'VALUE', value: 'Roe' }
                ]
              }
            }
          ]
        }
      ])
    },
    { button, name }
  )
  const before = await code(page)
  const shown = await present(page)
  await shown.locator('input').fill('Zo')
  await shown.getByText('Orders').click()
  await expect(shown.locator('.order').nth(1)).toContainText('Zoe Roe')
  // What was typed in the page is still there: the page was changed, not drawn again.
  await expect(shown.locator('input')).toHaveValue('Zo')
  expect(await code(page)).toBe(before)
})

/** The plugin data that has a component set with a State property run as a switch. */
function switchData() {
  const graph = new SceneGraph()
  const node = graph.createNode('COMPONENT_SET', graph.getPages()[0].id)
  return withBehaviour(node, {
    ...emptyBehaviour('switch'),
    booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
  })
}

for (const runs of [false, true])
  test(`${runs ? 'a control' : 'a component'} put in a page changes variant in it`, async ({
    page
  }) => {
    await writePage(page, ORDERS)
    const screen = await written(page)
    const list = await layer(page, 'list')
    await page.evaluate(
      ({ screen, list, pluginData }) => {
        const store = window.kalka?.getStore?.()
        if (!store) throw new Error('no store')
        const { graph } = store
        const set = graph.createNode('COMPONENT_SET', store.state.currentPageId, {
          name: 'Toggle',
          x: 2000,
          componentPropertyDefinitions: [
            {
              id: 'state',
              name: 'State',
              type: 'VARIANT',
              defaultValue: 'Off',
              variantOptions: ['Off', 'On']
            }
          ],
          ...(pluginData && { pluginData })
        })
        const [off, on] = ['Off', 'On'].map((state, at) =>
          graph.createNode('COMPONENT', set.id, {
            name: `State=${state}`,
            x: at * 80,
            width: 60,
            height: 30,
            fills: [
              {
                type: 'SOLID',
                color: { r: at, g: 0, b: 0, a: 1 },
                opacity: 1,
                visible: true
              }
            ],
            componentPropertyValues: { State: state }
          })
        )
        if (!pluginData)
          graph.updateNode(off.id, {
            reactions: [
              {
                trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] },
                actions: [
                  {
                    type: 'NODE',
                    destinationId: on.id,
                    navigation: 'CHANGE_TO',
                    transition: null,
                    preserveScrollPosition: false,
                    resetScrollPosition: false,
                    overlayRelativePosition: null
                  }
                ]
              }
            ]
          })
        store.createInstanceFromComponent(off.id, 0, 0, graph.getNode(list) ? list : screen)
      },
      { screen, list, pluginData: runs ? switchData() : null }
    )
    const shown = await present(page)
    const toggle = runs
      ? shown.getByRole('switch')
      : shown.locator('.list > [data-layer*="State="], .list > [data-layer*="Toggle"]')
    await expect(toggle).toHaveCount(1)
    await expect(toggle).toHaveCSS('background-color', 'rgb(0, 0, 0)')
    await shown.locator('input').fill('Zo')
    await toggle.click()
    await expect(toggle).toHaveCSS('background-color', 'rgb(255, 0, 0)')
    if (runs) await expect(toggle).toBeChecked()
    await expect(shown.locator('input')).toHaveValue('Zo')
    await expect(shown.locator('.order')).toHaveCount(3)
  })

test('clips play in a page: its own, and one a layer was filled with', async ({ page }) => {
  const clip = readFileSync('tests/fixtures/clip.webm')
  await writePage(
    page,
    `<style>.hero { width: 320px; height: 180px; border-radius: 12px }</style>
    <main><video src="data:video/webm;base64,${fromUint8Array(clip)}" muted autoplay loop width="160"></video>
    <div class="hero"><h2>Fresh</h2></div></main>`
  )
  const hero = await layer(page, 'hero')
  await page.evaluate(
    ({ hero, bytes }) => {
      const graph = window.kalka?.getStore?.().graph
      graph?.images.set('clip', new Uint8Array(bytes))
      graph?.updateNode(hero, {
        fills: [
          {
            type: 'VIDEO',
            color: { r: 1, g: 1, b: 1, a: 1 },
            opacity: 1,
            visible: true,
            videoHash: 'clip'
          }
        ]
      })
    },
    { hero, bytes: [...clip] }
  )
  const shown = await present(page)
  const clips = shown.locator('video')
  await expect(clips).toHaveCount(2)
  for (const at of [0, 1])
    await expect
      .poll(() => clips.nth(at).evaluate((video: HTMLVideoElement) => video.currentTime))
      .toBeGreaterThan(0)
  await expect(shown.locator('.hero')).toHaveCSS('border-radius', '12px')
  await expect(shown.locator('.hero h2')).toBeVisible()
})

test('the prototype exported as HTML shows the code of the page and follows its links', async ({
  page
}) => {
  // No font service has more fonts than there are here.
  await page.route(/^https:/, (route) => route.fulfill({ json: [] }))
  await writePage(page, ORDERS)
  const heading = await layer(page, 'Orders')
  await page.evaluate((heading) => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('no store')
    const details = store.graph.createNode('FRAME', store.state.currentPageId, {
      name: 'Details',
      x: 3000,
      width: 300,
      height: 200
    })
    store.graph.createNode('TEXT', details.id, { text: 'One order', width: 200, height: 20 })
    store.setReactions(heading, [
      {
        trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] },
        actions: [
          {
            type: 'NODE',
            destinationId: details.id,
            navigation: 'NAVIGATE',
            transition: null,
            preserveScrollPosition: false,
            resetScrollPosition: false,
            overlayRelativePosition: null
          }
        ]
      }
    ])
    store.clearSelection()
  }, heading)
  // Without a dialog to save with, the file is downloaded.
  await page.evaluate(() => {
    window.showSaveFilePicker = undefined
  })
  await page.getByRole('tab', { name: 'Prototype' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('prototype-export-html').click()
  ])
  const html = readFileSync(await download.path(), 'utf8')
  const file = await page.context().newPage()
  await file.setContent(html)
  const shown = file.frameLocator('#kalka-screen')
  const order = shown.locator('.order').first()
  await expect(order).toContainText('John Doe')
  await order.hover()
  await expect(order).toHaveCSS('background-color', 'rgb(255, 240, 200)')
  await shown.getByText('Orders').click()
  await expect(shown.getByText('One order')).toBeVisible()
  await file.close()
})
