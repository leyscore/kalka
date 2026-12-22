import { expect, test, type Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

/** Writes HTML as an agent does, then reads each named layer as its artboard draws it. */
async function writePage(page: Page, calls: Array<{ html: string; replace_id?: string }>) {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  for (const call of calls)
    await page.evaluate((input) => {
      const layers = window.kalka?.getStore?.().graph.getAllNodes() ?? []
      const replaced = [...layers].find((node) => node.name === input.replace_id)
      return window.kalka?.test?.automation?.('tool', {
        name: 'write_html',
        args: { ...input, ...(replaced && { replace_id: replaced.id }) }
      })
    }, call)
  await canvas.waitForRender()
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Kalka store not initialized')
    const layers: Record<string, Record<'x' | 'y' | 'width' | 'height', number> & Paint> = {}
    interface Paint {
      background: string
      color: string
      border: string
    }
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[data-kalka-artboard]'))
      for (const element of frame.contentDocument?.querySelectorAll('[data-kalka-id]') ?? []) {
        const node = store.graph.getNode(element.getAttribute('data-kalka-id') ?? '')
        if (!node) continue
        const { x, y, width, height } = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        layers[node.name] = {
          x,
          y,
          width,
          height,
          background: style.backgroundColor,
          color: style.color,
          border: `${style.borderBottomWidth} ${style.borderBottomColor}`
        }
      }
    return layers
  })
}

test('a page keeps its variables, its cascade and what it draws before and after elements', async ({
  page
}) => {
  const layers = await writePage(page, [
    {
      html: `<style>
        :root { --brand: #0a7d5a; --line: #ff0000 }
        .btn.ghost { background: #ffffff }
        .btn { background: var(--brand) }
        .tick::before { content: "✓"; margin-right: 8px }
        .bar::after { content: ""; position: absolute; left: 0; bottom: 0; width: 50%; height: 4px; background: var(--brand) }
      </style>
      <div id="Root" style="width: 400px; height: 300px; background: #eee; font: 16px/24px Inter">
        <div id="Row" style="height: 40px; border-bottom: 1px solid var(--line)"></div>
        <div id="Solid" class="btn" style="height: 20px"></div>
        <div id="Ghost" class="btn ghost" style="height: 20px"></div>
        <div id="Bare" class="btn" style="height: 20px; background: none"></div>
        <div id="Tick" class="tick">Frost</div>
        <div id="Under" class="bar" style="position: relative; height: 30px"></div>
      </div>`
    }
  ])
  expect(layers.Row?.border).toBe('1px rgb(255, 0, 0)')
  expect(layers.Solid?.background).toBe('rgb(10, 125, 90)')
  expect(layers.Ghost?.background).toBe('rgb(255, 255, 255)')
  expect(layers.Bare?.background).toBe('rgba(0, 0, 0, 0)')
  expect((layers.Frost?.x ?? 0) - (layers['✓']?.x ?? 0)).toBeGreaterThan(15)
  const line = Object.values(layers).find((layer) => layer.height === 4)
  expect(line).toMatchObject({ width: 200, background: 'rgb(10, 125, 90)' })
})

test('a section is sized, placed and styled by the frame it goes into', async ({ page }) => {
  const layers = await writePage(page, [
    {
      html: `<style>.plan h3 { color: #ff0000; margin: 0 } * { box-sizing: border-box }</style>
      <div id="Root" style="width: 640px; padding: 40px; display: flex; flex-direction: column">
        <div id="Text" style="height: 20px"></div>
        <div id="Plan" style="height: 20px"></div>
      </div>`
    },
    {
      html: '<section id="Text"><div id="Tall" style="height: 90px"></div></section>',
      replace_id: 'Text'
    },
    {
      html: '<section id="Plan" class="plan" style="padding: 10px"><h3>Seed</h3></section>',
      replace_id: 'Plan'
    }
  ])
  expect(layers.Text).toMatchObject({ width: 560, height: 90 })
  expect(layers.Plan?.y).toBe((layers.Text?.y ?? 0) + 90)
  expect(layers.Seed?.color).toBe('rgb(255, 0, 0)')
  // The frame follows the sections it holds, whatever the placeholders guessed.
  expect(layers.Root?.height).toBeCloseTo(80 + 90 + (layers.Plan?.height ?? 0), 0)
})

test('sections without a size push each other down, and one pinned to the bottom grows up', async ({
  page
}) => {
  const layers = await writePage(page, [
    {
      html: `<div id="Root" style="position: relative; width: 500px; height: 600px">
        <div id="Story"><div id="One"></div><div id="Two"></div></div>
        <div id="Foot" style="position: absolute; left: 20px; right: 20px; bottom: 30px"></div>
      </div>`
    },
    { html: '<div id="One" style="height: 70px"></div>', replace_id: 'One' },
    { html: '<div id="Two" style="height: 50px"></div>', replace_id: 'Two' },
    {
      html: '<div id="Foot" style="position: absolute; left: 20px; right: 20px; bottom: 30px; height: 100px"></div>',
      replace_id: 'Foot'
    }
  ])
  const top = layers.Root?.y ?? 0
  expect(layers.Two?.y).toBe(top + 70)
  expect(layers.Story?.height).toBe(120)
  expect(layers.Foot).toMatchObject({ y: top + 470, width: 460, height: 100 })
})

test('boxes keep the size the page gave them inside padding, borders and transforms', async ({
  page
}) => {
  const layers = await writePage(page, [
    {
      html: `<div id="Root" style="width: 400px; height: 400px; font: 16px/20px Inter">
        <div style="padding: 20px"><div id="Full" style="width: 100%; height: 30px"></div></div>
        <div id="Bubble" style="max-width: 100px; padding: 10px; border: 2px solid">Did the kiln survive the night?</div>
        <div style="position: relative; height: 60px"><i id="Inset" style="position: absolute; inset: 10px; height: auto; background: #f00"></i></div>
        <div id="Row" style="display: flex">
          <div id="Turned" style="width: 30px; height: 30px; transform: rotate(45deg)"></div>
          <div id="Skewed" style="width: 70px; height: 0; transform: skewX(-12deg)"></div>
          <div id="Next" style="width: 10px; height: 10px"></div>
        </div>
        <div id="Grid" style="display: grid; place-items: center; width: 60px; height: 60px; background: #eee">Ok</div>
      </div>`
    }
  ])
  expect(layers.Full?.width).toBe(360)
  expect(layers.Inset).toMatchObject({ width: 380, height: 40 })
  expect(layers.Bubble?.width).toBeCloseTo(124, 0)
  expect(layers.Skewed?.width).toBe(70)
  expect((layers.Next?.x ?? 0) - (layers.Row?.x ?? 0)).toBe(100)
  const middle = (layer?: { x: number; width: number }) => (layer?.x ?? 0) + (layer?.width ?? 0) / 2
  expect(Math.abs(middle(layers.Ok) - middle(layers.Grid))).toBeLessThan(1)
})

test('text is measured in its own font the first time that font is written', async ({ page }) => {
  const title =
    '<div style="width: 900px"><h1 id="Title" style="display: inline-block; margin: 0; font: 700 80px/90px Inter; white-space: nowrap">Know what ships</h1></div>'
  const [first, second] = [
    await writePage(page, [{ html: title }]),
    await writePage(page, [{ html: title }, { html: title }])
  ].map((layers) => layers['Know what ships']?.width ?? 0)
  expect(first).toBeGreaterThan(0)
  expect(Math.abs((first ?? 0) - (second ?? 0))).toBeLessThan(1)
})

test('lists, checkboxes and table rows keep what the browser draws for them', async ({ page }) => {
  const layers = await writePage(page, [
    {
      html: `<style>
        table { border-collapse: collapse } td { padding: 4px }
        tr { border-bottom: 1px solid #ff0000 } tr:nth-child(even) { background: #eeeeee }
      </style>
      <div id="Root" style="width: 400px; font: 16px/24px Inter">
        <ul style="margin: 0; padding-left: 24px"><li>Beans</li></ul>
        <ol start="3" style="margin: 0; padding-left: 24px"><li>Grind</li><li>Pour</li></ol>
        <ul style="margin: 0; list-style: none"><li>Plain</li></ul>
        <input type="checkbox" checked id="Check" style="width: 16px; height: 16px">
        <table><tr><td id="Odd">A</td></tr><tr><td id="Even">B</td></tr></table>
      </div>`
    }
  ])
  const written = await page.evaluate(() => {
    const graph = window.kalka?.getStore?.()?.graph
    return [...(graph?.getAllNodes() ?? [])].map(({ name, text, childIds }) => ({
      name,
      text,
      children: childIds.length
    }))
  })
  const texts = written.map((node) => node.text)
  expect(texts.filter((text) => /^[•\d]/.test(text))).toEqual(['•', '3.', '4.'])
  expect(written.find((node) => node.name === 'Check')?.children).toBe(1)
  expect(layers.Odd?.border).toBe('1px rgb(255, 0, 0)')
  expect(layers.Even?.background).toBe('rgb(238, 238, 238)')
})
