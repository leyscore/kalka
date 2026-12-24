import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { dropCode, writePage } from '#tests/helpers/written-html'

/**
 * How far each layer's box is from the element that draws it, in pixels, at most. A turned layer
 * keeps the box it has before it turns, so it isn't compared.
 */
function largestGap(page: Page) {
  return page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
    const id = frame?.dataset.kalkaArtboard
    const doc = frame?.contentDocument
    if (!graph || !id || !doc) return null
    const box = (id: string) =>
      doc.querySelector(`[data-kalka-id="${id}"]`)?.getBoundingClientRect() ?? null
    const root = box(id)
    if (!root) return null
    const origin = graph.getAbsolutePosition(id)
    let gap = 0
    let compared = 0
    const turned = (id: string | null): boolean => {
      const node = id ? graph.getNode(id) : undefined
      return node ? node.rotation !== 0 || turned(node.parentId) : false
    }
    for (const { node } of graph.flattenTree(id)) {
      const drawn = box(node.id)
      if (!drawn || turned(node.id)) continue
      compared++
      const place = graph.getAbsolutePosition(node.id)
      gap = Math.max(
        gap,
        Math.abs(drawn.x - root.x - (place.x - origin.x)),
        Math.abs(drawn.y - root.y - (place.y - origin.y)),
        Math.abs(drawn.width - node.width),
        Math.abs(drawn.height - node.height)
      )
    }
    return compared > 0 ? gap : null
  })
}

/** Computed CSS in the artboard's document. */
function drawn(page: Page, selector: string, property: string, pseudo?: string) {
  return page.evaluate(
    ([selector, property, pseudo]) => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')
      const element = frame?.contentDocument?.querySelector(selector)
      const style = element && frame?.contentWindow?.getComputedStyle(element, pseudo)
      return style ? style.getPropertyValue(property) : null
    },
    [selector, property, pseudo] as const
  )
}

/** The code of the artboard. */
function code(page: Page) {
  return page.evaluate(() => {
    const graph = window.kalka?.getStore?.().graph
    return graph && [...graph.getAllNodes()].find((node) => node.written)?.written?.html
  })
}

test('a page is drawn from the code it was written as, its layers on their elements', async ({
  page
}) => {
  const canvas = await writePage(
    page,
    `<style>
      :root { --ink: #14110f }
      body { margin: 0; padding: 24px; color: var(--ink); font: 16px/1.5 Arial }
      nav { display: flex; justify-content: space-between; border-top: 4px solid var(--ink) }
      nav a:hover { color: red }
      li::before { content: "x"; font-size: 9px }
      .turned { transform: rotate(5deg) }
      @media (max-width: 1200px) { h1 { font-size: 60px } }
    </style>
    <nav><b>Fournil</b><a href="/visit" data-track="go">Visit</a></nav>
    <h1>Bread that takes <em>three days</em></h1>
    <ul><li>Rye</li><li>Wheat</li></ul>
    <div class="turned"><p>Open</p></div>
    <table><tr><th>Loaf</th><td>Rye</td></tr></table>
    <script>document.body.innerHTML = ''</script>`
  )
  await expect.poll(() => drawn(page, 'body > h1', 'font-size')).toBe('60px')
  expect(await drawn(page, 'li', 'font-size', '::before')).toBe('9px')
  expect(await drawn(page, 'nav > a[data-track="go"]', 'display')).toBe('block')
  expect(await drawn(page, 'tbody > tr > td', 'display')).toBe('table-cell')
  expect(await drawn(page, 'script', 'display')).toBeNull()
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  canvas.assertNoErrors()
})

test('a page as tall as its window keeps the height of a window', async ({ page }) => {
  const canvas = await writePage(
    page,
    `<style>html, body { height: 100%; margin: 0 }</style>
     <header style="height:100vh;background:#eee">Hero</header><main style="height:300px">More</main>`
  )
  const height = () =>
    page.evaluate(() => {
      const graph = window.kalka?.getStore?.().graph
      const id = document.querySelector<HTMLIFrameElement>('iframe[data-kalka-artboard]')?.dataset
        .kalkaArtboard
      return id ? graph?.getNode(id)?.height : null
    })
  await expect.poll(height).toBe(1200)
  await canvas.waitForRender()
  expect(await height()).toBe(1200)
  canvas.assertNoErrors()
})

test('an edit of a layer is written into the page and drawn from it', async ({ page }) => {
  const canvas = await writePage(
    page,
    `<style>.card { width: 300px; padding: 20px; background: #eee } .card:hover { opacity: 1 }</style>
     <main style="width:800px"><div class="card"><p>Open</p></div><p>After</p></main>`
  )
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const edit = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const card =
        store && [...store.graph.getAllNodes()].find((node) => node.htmlClasses.includes('card'))
      if (!store || !card) return
      store.select([card.id])
      store.setOpacity(0.5)
      store.updateNodeWithUndo(card.id, { width: 500 }, 'Resize')
    })
  const written = await code(page)
  await edit()
  await expect.poll(() => drawn(page, '.card', 'opacity')).toBe('0.5')
  await expect.poll(() => drawn(page, '.card', 'width')).toBe('500px')
  expect(await code(page)).toContain('.card:hover { opacity: 1 !important }')
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)

  await page.evaluate(() => {
    window.kalka?.getStore?.().undo.undo()
    window.kalka?.getStore?.().undo.undo()
  })
  expect(await code(page)).toBe(written)
  await expect.poll(() => drawn(page, '.card', 'opacity')).toBe('1')
  canvas.assertNoErrors()
})

test('a gesture shows on the page as it goes, and its code is written once it ends', async ({
  page
}) => {
  const canvas = await writePage(
    page,
    `<style>.card { width: 300px; background: #eee }</style>
     <main style="width:800px"><div class="card" style="color: red"><p>Open</p></div></main>`
  )
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  const drag = (end: 'commit' | 'cancel') =>
    page.evaluate((end) => {
      const store = window.kalka?.getStore?.()
      const card =
        store && [...store.graph.getAllNodes()].find((node) => node.htmlClasses.includes('card'))
      if (!store || !card) return
      const preview = store.beginNodePreview('Resize')
      preview.update(card.id, { width: 420 })
      window.setTimeout(() => preview[end](), 600)
    }, end)
  await drag('cancel')
  await expect.poll(() => drawn(page, '.card', 'width')).toBe('420px')
  expect(await code(page)).toBe(written)
  await expect.poll(() => drawn(page, '.card', 'width')).toBe('300px')
  expect(await code(page)).toBe(written)

  await drag('commit')
  await expect.poll(() => drawn(page, '.card', 'width')).toBe('420px')
  await expect.poll(() => code(page)).toContain('width: 420px')
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  canvas.assertNoErrors()
})

test('words typed in a layer go into its element, around the markup in it', async ({ page }) => {
  const canvas = await writePage(
    page,
    `<main style="width:800px"><p>Open <a class="day" href="/days">daily</a></p><p>After</p></main>`
  )
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  const edit = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const text =
        store && [...store.graph.getAllNodes()].find((node) => node.text === 'Open daily')
      if (!store || !text) throw new Error('No text')
      store.select([text.id])
      store.startTextEditing(text.id)
    })
  const editable = page.frameLocator('iframe[data-kalka-artboard]').locator('.ProseMirror')
  await edit()
  await expect(editable).toBeVisible()
  // Leaving without typing leaves the page as it was.
  await page.keyboard.press('Escape')
  await expect(editable).toHaveCount(0)
  await expect.poll(() => drawn(page, 'a.day', 'display')).toBe('inline')
  expect(await code(page)).toBe(written)

  await edit()
  await expect(editable).toBeVisible()
  await expect(editable).toBeFocused()
  // It opens with all of its words selected, and may miss the first key when opened again.
  await expect(async () => {
    await page.keyboard.press('ArrowLeft')
    expect(await editable.evaluate((text) => text.ownerDocument.getSelection()?.isCollapsed)).toBe(
      true
    )
  }).toPass()
  await page.keyboard.type('Now ')
  await expect(editable).toHaveText('Now Open daily')
  await page.keyboard.press('Escape')
  await expect.poll(() => code(page)).toBe(written?.replace('Open', 'Now Open'))
  await expect.poll(() => drawn(page, 'a.day', 'display')).toBe('inline')
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)

  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await code(page)).toBe(written)
  canvas.assertNoErrors()
})

test('layers deleted, duplicated, added and grouped change the code that draws them', async ({
  page
}) => {
  const canvas = await writePage(
    page,
    `<style>.row { display: flex; gap: 12px } .card { width: 200px; padding: 20px; background: #eee }</style>
     <main style="width:800px"><div class="row">
       <a class="card" href="/rye"><p>Rye</p></a>
       <a class="card" href="/oat"><p>Oat</p></a>
     </div><p>After</p></main>`
  )
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  /** Selects the card that says `text`, then does something with the editor. */
  const onCard = (text: string, action: 'duplicate' | 'delete' | 'group' | 'add') =>
    page.evaluate(
      ([text, action]) => {
        const store = window.kalka?.getStore?.()
        const word = store && [...store.graph.getAllNodes()].find((node) => node.text === text)
        const card = word?.parentId ? store?.graph.getNode(word.parentId) : undefined
        if (!store || !card?.parentId) throw new Error(`No card says ${text}`)
        store.select([card.id])
        if (action === 'duplicate') store.duplicateSelected()
        if (action === 'delete') store.deleteSelected()
        if (action === 'group') store.groupSelected()
        if (action === 'add') store.createShape('RECTANGLE', 10, 10, 40, 30, card.id)
      },
      [text, action] as const
    )
  const cards = () =>
    page.frameLocator('iframe[data-kalka-artboard]').locator('.row a.card').allInnerTexts()

  await onCard('Rye', 'duplicate')
  await expect.poll(cards).toEqual(['Rye', 'Oat', 'Rye'])
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  await onCard('Oat', 'delete')
  await expect.poll(cards).toEqual(['Rye', 'Rye'])
  expect(await code(page)).not.toContain('/oat')
  await onCard('Rye', 'add')
  await expect.poll(() => drawn(page, '.card > div', 'width')).toBe('40px')
  await onCard('Rye', 'group')
  await expect.poll(() => drawn(page, '.row > div > .card', 'display')).not.toBeNull()
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)

  for (let step = 0; step < 4; step++)
    await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await code(page)).toBe(written)
  await expect.poll(cards).toEqual(['Rye', 'Oat'])
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  canvas.assertNoErrors()
})

test('a page is presented from its own code, its hovers and links among it', async ({ page }) => {
  await writePage(
    page,
    `<style>
      :root { --ink: #0a141e }
      html { font-size: 10px }
      a { color: var(--ink); font-size: 2rem; display: block; width: 50vw }
      a:hover { color: #c80000 }
      @media (max-width: 1100px) { p { letter-spacing: 3px } }
      @media (min-width: 1100px) { p { word-spacing: 9px } }
    </style>
    <main><a href="https://example.com/">Visit</a><p>Open daily</p></main>`
  )
  const id = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const node = store && [...store.graph.getAllNodes()].find((node) => node.written)
    if (!store || !node) return ''
    store.startPlay({ startId: node.id })
    return node.id
  })
  const link = page.locator(`[data-present-frame="${id}"]`).getByRole('link')
  await expect(link).toHaveCSS('color', 'rgb(10, 20, 30)')
  await expect(link).toHaveCSS('font-size', '20px')
  await expect(link).toHaveCSS('width', '500px')
  const text = page.locator(`[data-present-frame="${id}"] p`)
  await expect(text).toHaveCSS('letter-spacing', '3px')
  await expect(text).toHaveCSS('word-spacing', '0px')
  await link.hover()
  await expect(link).toHaveCSS('color', 'rgb(200, 0, 0)')
  await link.click()
  await expect(link).toBeVisible()
})

test('an agent changes a rule of the page and the canvas shows it on the same layers', async ({
  page
}) => {
  const canvas = await writePage(
    page,
    '<style>.card { padding: 24px }</style><main><div class="card"><p>One <b>bold</b></p></div></main>'
  )
  const edited = await page.evaluate(async () => {
    const graph = window.kalka?.getStore?.().graph
    const node = graph && [...graph.getAllNodes()].find((node) => node.written)
    if (!graph || !node) return null
    const ids = () => graph.flattenTree(node.id).map(({ node }) => node.id)
    const before = ids()
    await window.kalka?.test?.automation?.('tool', {
      name: 'edit_html',
      args: { id: node.id, find: 'padding: 24px', replace: 'padding: 60px' }
    })
    return { before, after: ids() }
  })
  await canvas.waitForRender()
  expect(edited?.after).toEqual(edited?.before)
  expect(await drawn(page, '.card', 'padding-top')).toBe('60px')
  expect(await code(page)).toContain('.card { padding: 60px }')
  expect(await largestGap(page)).toBeLessThan(1)
})

/** A page whose layout and colors are written on its elements, as agents write them. */
const GRID = `<style>* { box-sizing: border-box } h1, p { margin: 0 }</style>
  <main style="width: 900px; padding: 20px; display: flex; flex-direction: column; gap: 10px; background: #fff7ed; color: #7c2d12">
    <h1>Bread</h1><p>Open daily</p>
    <div class="grid" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px">
      ${['Rye', 'Oat', 'Fig', 'Nut', 'Bun', 'Pie'].map((name) => `<div class="card" style="background: #fed7aa; color: #7c2d12; padding: 20px">${name}</div>`).join('')}
    </div>
  </main>`

/** Where the element that says `text` is drawn in its artboard, and its size. */
function boxOf(page: Page, text: string) {
  return page.evaluate((text) => {
    const doc = document.querySelector<HTMLIFrameElement>(
      'iframe[data-kalka-artboard]'
    )?.contentDocument
    const element = [...(doc?.querySelectorAll('h1, p, .card') ?? [])].find(
      (element) => element.textContent === text
    )
    if (!element) return null
    const { x, y, width, height } = element.getBoundingClientRect()
    return [x, y, width, height].map(Math.round)
  }, text)
}

test('a page keeps its colors when it is resized and when a card in it is painted', async ({
  page
}) => {
  const canvas = await writePage(page, GRID)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const root = store && [...store.graph.getAllNodes()].find((node) => node.written)
    if (!store || !root) throw new Error('No page')
    store.updateNodeWithUndo(root.id, { width: 1000 }, 'Resize')
  })
  await expect.poll(async () => (await boxOf(page, 'Rye'))?.[2]).toBe(309)
  expect(await drawn(page, 'main', 'background-color')).toBe('rgb(255, 247, 237)')
  expect(await drawn(page, '.card', 'background-color')).toBe('rgb(254, 215, 170)')
  expect(await drawn(page, '.card', 'color')).toBe('rgb(124, 45, 18)')
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await code(page)).toBe(written)

  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const card =
      store && [...store.graph.getAllNodes()].find((node) => node.htmlClasses.includes('card'))
    if (!store || !card) throw new Error('No card')
    const [fill] = card.fills
    const color = { r: 0, g: 0, b: 1, a: 1 }
    store.updateNodeWithUndo(card.id, { fills: [{ ...fill, color }] }, 'Change fill')
  })
  await expect.poll(() => drawn(page, '.card', 'background-color')).toBe('rgb(0, 0, 255)')
  expect(await drawn(page, '.card', 'color')).toBe('rgb(124, 45, 18)')
  canvas.assertNoErrors()
})

test('cards of a grid stay where they are when they are grouped', async ({ page }) => {
  const canvas = await writePage(page, GRID)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  const before = [await boxOf(page, 'Oat'), await boxOf(page, 'Fig')]
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const cards =
      store && [...store.graph.getAllNodes()].filter((node) => node.htmlClasses.includes('card'))
    if (!store || !cards) throw new Error('No cards')
    store.select([cards[1].id, cards[2].id])
    store.groupSelected()
  })
  await expect.poll(() => drawn(page, '.grid > div > .card', 'position')).toBe('absolute')
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  expect([await boxOf(page, 'Oat'), await boxOf(page, 'Fig')]).toEqual(before)
  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await code(page)).toBe(written)
  canvas.assertNoErrors()
})

test('a layer its page lays out stays on its element when the arrow keys push it', async ({
  page
}) => {
  const canvas = await writePage(page, GRID)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const text = store && [...store.graph.getAllNodes()].find((node) => node.text === 'Open daily')
    if (!store || !text) throw new Error('No text')
    store.select([text.id])
  })
  await page.keyboard.press('Shift+ArrowDown')
  // The run of presses ends, and is recorded, a while after the last.
  await page.waitForTimeout(600)
  expect(await code(page)).toBe(written)
  expect(await largestGap(page)).toBeLessThan(0.6)
  canvas.assertNoErrors()
})

/** Selects layers of the page: itself, or the cards that say `names`. */
function select(page: Page, names?: string[]) {
  return page.evaluate((names) => {
    const store = window.kalka?.getStore?.()
    const nodes = store ? [...store.graph.getAllNodes()] : []
    const wanted = names
      ? nodes.filter(
          (node) =>
            node.htmlClasses.includes('card') &&
            store?.graph.getChildren(node.id).some((text) => names.includes(text.text))
        )
      : nodes.filter((node) => node.written)
    store?.select(wanted.map((node) => node.id))
  }, names)
}

const CARDS = ['Rye', 'Oat', 'Fig', 'Nut', 'Bun', 'Pie']
const cardBoxes = (page: Page) => Promise.all(CARDS.map((name) => boxOf(page, name)))

test('a width typed for a page changes that width alone in its code', async ({ page }) => {
  const canvas = await writePage(page, GRID)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  for (const width of [1000, 800]) {
    await select(page)
    const field = page.getByRole('spinbutton', { name: 'Width', exact: true }).first()
    await field.click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(String(width))
    await page.keyboard.press('Enter')
    await expect
      .poll(async () => (await boxOf(page, 'Rye'))?.[2])
      .toBe(Math.round((width - 72) / 3))
    // Pages may count padding out of a width, where a layer's holds it.
    expect(await code(page)).toBe(
      written
        ?.replace('width: 900px', `width: ${width}px`)
        .replace('color: #7c2d12">', 'color: #7c2d12; box-sizing: border-box">')
    )
    await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  }
  canvas.assertNoErrors()
})

test('cards of two rows stay where they are when they are grouped, and the others too', async ({
  page
}) => {
  const canvas = await writePage(page, GRID)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  const before = await cardBoxes(page)
  await select(page, ['Fig', 'Nut'])
  await page.keyboard.press('ControlOrMeta+g')
  await expect.poll(() => drawn(page, '.grid > div > .card', 'position')).toBe('absolute')
  await expect.poll(() => cardBoxes(page)).toEqual(before)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await code(page)).toBe(written)
  await expect.poll(() => cardBoxes(page)).toEqual(before)
  canvas.assertNoErrors()
})

test('the arrow keys move a card its page lays out, and the others stay', async ({ page }) => {
  const canvas = await writePage(page, GRID)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  const before = await cardBoxes(page)
  await select(page, ['Oat'])
  await page.keyboard.press('Shift+ArrowRight')
  const moved = before.map((box, at) => (at === 1 && box ? [box[0] + 10, ...box.slice(1)] : box))
  await expect.poll(() => cardBoxes(page)).toEqual(moved)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  await page.evaluate(() => window.kalka?.getStore?.().undoAction())
  expect(await code(page)).toBe(written)
  canvas.assertNoErrors()
})

test('a page dragged to the width of a phone keeps the rules of one once let go', async ({
  page
}) => {
  const canvas = await writePage(
    page,
    `<style>
      main { width: 1200px } .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px }
      svg { width: 100%; height: 200px; background: #eee }
      @media (max-width: 640px) { main { width: 390px } .grid { grid-template-columns: 1fr } }
    </style>
    <main><div class="grid"><div><svg></svg></div><div><svg></svg></div><div><svg></svg></div></div></main>`
  )
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const [artboard] = store?.graph.getChildren(store.state.currentPageId) ?? []
    if (!store || !artboard) return
    store.select([artboard.id])
    store.zoomToFit()
  })
  await canvas.waitForRender()
  const frame = page.locator('iframe[data-kalka-artboard]')
  const box = await frame.boundingBox()
  if (!box) throw new Error('The page is not drawn')
  const zoom = box.width / 1200
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width, y)
  await page.mouse.down()
  for (const width of [900, 640, 390]) await page.mouse.move(box.x + width * zoom, y, { steps: 5 })
  await page.mouse.up()

  const seen = () =>
    frame.evaluate((element: HTMLIFrameElement) => {
      const view = element.contentWindow
      const grid = element.contentDocument?.querySelector('.grid')
      const columns = view && grid && view.getComputedStyle(grid).gridTemplateColumns
      const store = window.kalka?.getStore?.()
      const [artboard] = store?.graph.getChildren(store.state.currentPageId) ?? []
      return { innerWidth: view?.innerWidth, columns: columns?.split(' ').length, artboard }
    })
  await canvas.waitForRender()
  await expect.poll(async () => (await seen()).columns).toBe(1)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const { innerWidth, artboard } = await seen()
  expect(artboard?.width).toBeCloseTo(390, -1)
  expect(innerWidth).toBe(Math.round(artboard?.width ?? 0))
  // Only the width dragged is written: what is in the page is still laid out by it.
  const dragged = await code(page)
  expect(dragged?.match(/style="[^"]*"/g)).toHaveLength(1)
  expect(dragged).toMatch(/<main style="width: [\d.]+px; box-sizing: border-box;">/)
  await expect.poll(() => drawn(page, 'svg', 'background-color')).toBe('rgb(238, 238, 238)')
  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await code(page)).not.toContain('style="')
  await expect.poll(async () => (await seen()).columns).toBe(3)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  await page.evaluate(() => window.kalka?.getStore?.().undo.redo())
  expect(await code(page)).toBe(dragged)
  await expect.poll(async () => (await seen()).columns).toBe(1)
  canvas.assertNoErrors()
})

test('a page of several elements dragged to the width of a phone settles, and undo brings it back', async ({
  page
}) => {
  const canvas = await writePage(
    page,
    `<style>
      h1 { margin: 0; padding: 48px 48px 0; font-size: 56px }
      .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; padding: 48px }
      .card { padding: 24px; height: 160px; background: #eee }
      @media (max-width: 600px) { h1 { font-size: 28px; padding: 16px } .grid { grid-template-columns: 1fr; padding: 16px } }
    </style>
    <h1>Moka</h1><div class="grid"><div class="card">One</div><div class="card">Two</div><div class="card">Three</div></div>`
  )
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const boxes = () =>
    page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      if (!store) return []
      const inside = (id: string): number[][] => {
        const layer = store.graph.getNode(id)
        if (!layer) return []
        const { x, y, width, height } = layer
        return [[x, y, width, height].map(Math.round), ...layer.childIds.flatMap(inside)]
      }
      return store.graph.getChildren(store.state.currentPageId).flatMap(({ id }) => inside(id))
    })
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const [artboard] = store?.graph.getChildren(store.state.currentPageId) ?? []
    if (!store || !artboard) return
    store.select([artboard.id])
    store.zoomToFit()
  })
  await canvas.waitForRender()
  const before = await boxes()
  const box = await page.locator('iframe[data-kalka-artboard]').boundingBox()
  if (!box) throw new Error('The page is not drawn')
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + box.width, y)
  await page.mouse.down()
  const phone = (box.width * 390) / (before[0]?.[2] ?? 0)
  await page.mouse.move(box.x + phone, y, { steps: 12 })
  await page.mouse.up()

  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  await canvas.waitForRender()
  const dragged = await boxes()
  expect(dragged[0]?.[2]).toBeCloseTo(390, -1)
  // Every element across the page is as wide as it, not as wide as before.
  expect(Math.max(...dragged.map(([, , width]) => width ?? 0))).toBe(dragged[0]?.[2])
  // Measured again, it stays as it is.
  for (let look = 0; look < 5; look++) {
    await page.evaluate(() => window.kalka?.getStore?.().requestRender())
    await canvas.waitForRender()
  }
  expect(await boxes()).toEqual(dragged)

  await page.evaluate(() => window.kalka?.getStore?.().undoAction())
  await expect.poll(boxes).toEqual(before)
  canvas.assertNoErrors()
})

/** The middle of the element that says `text`, on the screen. */
async function onScreen(page: Page, text: string) {
  const frame = await page.locator('iframe[data-kalka-artboard]').boundingBox()
  const box = await boxOf(page, text)
  const zoom = await page.evaluate(() => window.kalka?.getStore?.().state.zoom ?? 1)
  if (!frame || !box) throw new Error(`"${text}" isn't drawn`)
  const [x, y, width, height] = box
  return { x: frame.x + (x + width / 2) * zoom, y: frame.y + (y + height / 2) * zoom, zoom }
}

test('a card its page lays out follows the pointer that drags it, and the others stay', async ({
  page
}) => {
  const canvas = await writePage(page, GRID)
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  const written = await code(page)
  const before = await cardBoxes(page)
  await select(page, ['Oat'])
  const from = await onScreen(page, 'Oat')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 20 * from.zoom, from.y + 15 * from.zoom, { steps: 6 })
  await expect.poll(async () => (await boxOf(page, 'Oat'))?.[0]).not.toBe(before[1]?.[0])
  expect(await code(page)).toBe(written)
  const during = await cardBoxes(page)
  await page.mouse.up()
  await expect.poll(() => code(page)).toContain('position: relative')
  await expect.poll(() => cardBoxes(page)).toEqual(during)
  expect(during.toSpliced(1, 1)).toEqual(before.toSpliced(1, 1))
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  await page.evaluate(() => window.kalka?.getStore?.().undo.undo())
  expect(await code(page)).toBe(written)
  await expect.poll(() => cardBoxes(page)).toEqual(before)

  // Dropped on another card, it goes in it, and its page lays out the ones that stay.
  const target = await onScreen(page, 'Bun')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => drawn(page, '.card > .card', 'position')).toBe('absolute')
  await expect.poll(async () => (await boxOf(page, 'Fig'))?.slice(0, 2)).toEqual([312, 99])
  await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
  canvas.assertNoErrors()
})

for (const fromCode of [true, false])
  test(`layers in frames with borders stay on their elements, ${fromCode ? 'drawn from code' : 'as layers'}`, async ({
    page
  }) => {
    const canvas = await writePage(
      page,
      `<section style="position: relative; width: 600px; padding: 40px; border: 4px solid #111">
        <p>Open</p>
        <div style="padding: 10px; border: 3px solid #d00; border-left-width: 9px"><p>Daily</p></div>
        <i style="position: absolute; left: 12px; top: 6px; width: 30px; height: 20px"></i>
        <b style="position: absolute; right: 12px; bottom: 6px; width: 30px; height: 20px"></b>
      </section>`
    )
    if (!fromCode) await dropCode(page)
    await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
    // Placed again after an edit, layers do not creep away from the border.
    const places = () =>
      page.evaluate(() => {
        const graph = window.kalka?.getStore?.().graph
        const nodes = graph ? [...graph.getAllNodes()] : []
        return nodes.filter((node) => node.width === 30).map((node) => [node.x, node.y])
      })
    const before = await places()
    expect(before[0]).toEqual([16, 10])
    await page.evaluate(() => {
      const store = window.kalka?.getStore?.()
      const small = store && [...store.graph.getAllNodes()].filter((node) => node.width === 30)
      for (const node of small ?? []) store?.updateNodeWithUndo(node.id, { opacity: 0.5 }, 'Fade')
    })
    await canvas.waitForRender()
    expect(await places()).toEqual(before)
    await expect.poll(() => largestGap(page)).toBeLessThan(0.6)
    canvas.assertNoErrors()
  })

test('texts without an element of their own have the place the browser gives their words', async ({
  page
}) => {
  const canvas = await writePage(
    page,
    `<style>.tick::before { content: "✓"; margin-right: 8px }</style>
     <main style="width: 400px; font: 16px/24px Inter">
       <div class="tick">Frost</div>
       <div style="display: grid; place-items: center; width: 60px; height: 60px">Ok</div>
       <p style="margin: 0; width: 90px; line-height: 40px; text-align: center">Today</p>
       <a style="display: flex; align-items: center; gap: 14px; height: 44px; padding: 0 14px"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 4v16"/></svg>Library</a>
     </main>`
  )
  const gaps = () =>
    page.evaluate(() => {
      const graph = window.kalka?.getStore?.().graph
      const doc = document.querySelector<HTMLIFrameElement>(
        'iframe[data-kalka-artboard]'
      )?.contentDocument
      if (!graph || !doc) return null
      const texts = [...graph.getAllNodes()].filter((node) => node.type === 'TEXT')
      const gapOf = (words: string): number => {
        const layer = texts.find((node) => node.text === words)
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        let drawn = walker.nextNode()
        while (drawn && drawn.textContent?.trim() !== words) drawn = walker.nextNode()
        if (!layer || !drawn) return Infinity
        const range = doc.createRange()
        range.selectNodeContents(drawn)
        const box = range.getBoundingClientRect()
        const place = graph.getAbsolutePosition(layer.id)
        // A paragraph is as wide as its column, with its words where it aligns them.
        return Math.max(
          Math.abs(place.x + layer.width / 2 - (box.x + box.width / 2)),
          Math.abs(place.y + layer.height / 2 - (box.y + box.height / 2))
        )
      }
      return ['Frost', 'Ok', 'Today', 'Library'].map((words) => gapOf(words))
    })
  const largest = async () => Math.max(...((await gaps()) ?? [Infinity]))
  expect(await largest()).toBeLessThan(1)

  // They follow what an edit moves around them.
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const icon = store && [...store.graph.getAllNodes()].find((node) => node.name === 'svg')
    if (icon) store.updateNodeWithUndo(icon.id, { width: 48 }, 'Resize')
  })
  await canvas.waitForRender()
  const left = () =>
    page.evaluate(() => {
      const graph = window.kalka?.getStore?.().graph
      return graph && [...graph.getAllNodes()].find((node) => node.text === 'Library')?.x
    })
  await expect.poll(left).toBe(76)
  expect(await largest()).toBeLessThan(1)
  canvas.assertNoErrors()
})
