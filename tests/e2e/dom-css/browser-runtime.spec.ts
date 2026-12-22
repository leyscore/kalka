import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { expect, test } from '@playwright/test'
import { toUint8Array } from 'js-base64'

import { browserHTMLToSceneGraph, compileTailwindCSS, jsx } from '@kalka/dom-css'
import type * as Importer from '@kalka/dom-css/browser'

import { importWebPage } from '#tests/helpers/editor/web-import'

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADElEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** Every way out of a box, for a property CSS keeps per side. */
const sides = (property: string, value: string) =>
  Object.fromEntries(
    ['top', 'right', 'bottom', 'left'].map((side) => [property.replace('*', side), value])
  )

const CARD = 'flex flex-col gap-3 w-80 h-44 p-6 rounded-xl bg-white text-slate-900'
/** The layer the card above becomes. */
const CARD_LAYER = {
  type: 'FRAME',
  width: 320,
  height: 176,
  layoutMode: 'VERTICAL',
  itemSpacing: 12,
  paddingLeft: 24
}

/** Elements dressed with Tailwind, and what the browser makes of their classes. */
const DRESSED = [
  {
    tag: 'article',
    classes: CARD,
    styles: {
      display: 'flex',
      'flex-direction': 'column',
      gap: '12px',
      width: '320px',
      height: '176px',
      'border-radius': '12px',
      'background-color': 'rgb(255, 255, 255)',
      color: expect.stringMatching(/^(oklch|rgb)\(/),
      ...sides('padding-*', '24px')
    }
  },
  {
    tag: 'button',
    classes:
      'inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white',
    styles: {
      display: 'inline-flex',
      'align-items': 'center',
      'justify-content': 'center',
      gap: '8px',
      'padding-left': '16px',
      'padding-top': '8px',
      'font-size': '14px',
      'font-weight': '500',
      'border-radius': '6px',
      color: 'rgb(255, 255, 255)'
    }
  },
  {
    tag: 'input',
    classes: 'h-10 w-80 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900',
    styles: {
      width: '320px',
      height: '40px',
      'padding-left': '12px',
      'border-radius': '6px',
      'font-size': '14px',
      ...sides('border-*-width', '1px')
    }
  },
  {
    tag: 'nav',
    classes:
      'flex h-12 w-96 items-center justify-between rounded-xl border border-slate-200 bg-white px-4',
    styles: {
      display: 'flex',
      'align-items': 'center',
      'justify-content': 'space-between',
      width: '384px',
      height: '48px',
      'padding-left': '16px',
      'border-radius': '12px'
    }
  },
  {
    tag: 'span',
    classes:
      'inline-flex h-6 items-center justify-center rounded-full bg-sky-100 px-2.5 text-xs font-semibold text-sky-700',
    styles: {
      display: 'inline-flex',
      'align-items': 'center',
      'justify-content': 'center',
      height: '24px',
      'padding-left': '10px',
      // As round as it gets: Tailwind asks for an infinite radius.
      'border-radius': expect.stringMatching(/^3\.\d+e\+\d+px$/),
      'font-size': '12px',
      'font-weight': '600'
    }
  }
]

for (const { tag, classes, styles } of DRESSED) {
  test(`a ${tag} dressed with Tailwind is read as the browser draws it`, async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<${tag} class="${classes}"></${tag}>`,
      css: await compileTailwindCSS(classes.split(' '))
    })
    expect(imported.styles(tag)).toMatchObject(styles)
  })
}

test('a screen written by hand is read as the browser draws it', async ({ page }) => {
  const imported = await importWebPage(page, {
    css: `
      body { margin: 0; font: 14px/20px sans-serif }
      nav { display: flex; align-items: center; justify-content: space-between; box-sizing: border-box; width: 416px; height: 48px; padding: 0 16px; border-radius: 12px }
      .new { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 9999px; background: #e0f2fe; color: #0369a1; font-size: 12px; font-weight: 600 }
      dialog { display: flex; flex-direction: column; gap: 16px; box-sizing: border-box; width: 360px; min-width: 320px; max-width: 420px; padding: 24px; box-shadow: 0 16px 40px #0f172a29 }
      input { box-sizing: border-box; width: 312px; height: 40px; padding: 0 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px }`,
    html: `
      <nav><b>Kalka</b><div><a>Docs</a> <span class="new">New</span></div></nav>
      <dialog open><h2>Import a page</h2><input value="https://kalka.design"></dialog>`
  })

  expect(imported.styles('nav')).toMatchObject({
    display: 'flex',
    'align-items': 'center',
    'justify-content': 'space-between',
    width: '416px',
    height: '48px',
    'padding-left': '16px',
    'border-radius': '12px'
  })
  expect(imported.styles('new')).toMatchObject({
    display: 'inline-flex',
    'align-items': 'center',
    height: '24px',
    'padding-left': '10px',
    'border-radius': '9999px',
    'background-color': 'rgb(224, 242, 254)',
    color: 'rgb(3, 105, 161)',
    'font-size': '12px',
    'font-weight': '600'
  })
  expect(imported.styles('dialog')).toMatchObject({
    display: 'flex',
    'flex-direction': 'column',
    gap: '16px',
    width: '360px',
    'min-width': '320px',
    'max-width': '420px',
    'padding-top': '24px',
    'box-shadow': expect.stringContaining('rgba(15, 23, 42, 0.16)')
  })
  expect(imported.styles('input')).toMatchObject({
    width: '312px',
    height: '40px',
    'padding-left': '12px',
    'border-radius': '8px',
    'font-size': '14px',
    ...sides('border-*-width', '1px')
  })
  expect(imported.words).toEqual(['Kalka', 'Docs', 'New', 'Import a page', 'https://kalka.design'])
})

test('variables and sums are read as the lengths they come to', async ({ page }) => {
  const imported = await importWebPage(page, {
    css: `
      :root { --step: 0.25rem; --narrow: 10rem }
      section { --between: calc(var(--step) * 3); display: flex; gap: var(--between); padding: calc(var(--step) * 6); width: calc(var(--missing, var(--narrow)) + 16px) }`,
    html: '<section><h1>Title</h1></section>'
  })
  expect(imported.styles('section')).toMatchObject({
    gap: '12px',
    'padding-top': '24px',
    width: '176px'
  })
})

test('borders, shapes, pictures and capitals are read as drawn, and drawn as layers', async ({
  page
}) => {
  const imported = await importWebPage(page, {
    css: `
      .outline { border: 2px dashed #0f172a; width: 160px; height: 80px }
      .wide { aspect-ratio: 16 / 9; width: 320px }
      img { aspect-ratio: 16 / 9; object-fit: contain; width: 320px }
      h1 { text-transform: uppercase; white-space: nowrap }`,
    html: `<div class="outline"></div><div class="wide"></div><img alt="Preview" src="${PIXEL}"><h1>Kalka</h1>`
  })

  expect(imported.styles('outline')).toMatchObject({
    width: '160px',
    height: '80px',
    ...sides('border-*-color', 'rgb(15, 23, 42)'),
    ...sides('border-*-style', 'dashed'),
    ...sides('border-*-width', '2px')
  })
  expect(imported.styles('wide')).toMatchObject({ 'aspect-ratio': '16 / 9', height: '180px' })
  expect(imported.styles('img')).toMatchObject({ 'object-fit': 'contain', height: '180px' })
  expect(imported.styles('h1')).toMatchObject({ 'text-transform': 'uppercase' })

  const picture = imported.layers.find(({ fills }) => fills[0]?.type === 'IMAGE')
  expect(picture).toMatchObject({ type: 'FRAME', width: 320, height: 180 })
  expect(picture?.fills[0].imageScaleMode).toBe('FIT')
  expect(picture?.pictureSize).toBe(toUint8Array(PIXEL.split(',')[1]).length)
  const title = imported.layers.find(({ type }) => type === 'TEXT')
  expect(title).toMatchObject({ text: 'Kalka', textCase: 'UPPER', maxLines: 1 })
})

test('a wrapping row and a layer placed on it keep their places', async ({ page }) => {
  const imported = await importWebPage(page, {
    css: `
      section { display: flex; flex-wrap: wrap; gap: 12px 20px; overflow: clip; position: relative; width: 240px; height: 120px }
      .chip { align-self: center; position: absolute; left: 16px; top: 24px; min-width: 48px; max-width: 96px; width: 80px; height: 32px }`,
    html: '<section><div class="chip">Chip</div></section>'
  })
  expect(imported.styles('section')).toMatchObject({
    display: 'flex',
    'flex-wrap': 'wrap',
    'column-gap': '20px',
    'row-gap': '12px',
    overflow: 'clip',
    position: 'relative',
    width: '240px',
    height: '120px'
  })
  expect(imported.styles('chip')).toMatchObject({
    'align-self': 'center',
    position: 'absolute',
    left: '16px',
    top: '24px',
    'min-width': '48px',
    'max-width': '96px',
    width: '80px',
    height: '32px'
  })
  expect(imported.layer('Chip')).toMatchObject({ x: 16, y: 24, height: 32 })
})

test('a page follows the screen it is read for, and its own font sizes', async ({ page }) => {
  const source = {
    css: `
      :root { font-size: 10px }
      section { font-size: 20px; width: 20rem; padding: 2em }
      @media (min-width: 800px) { section { width: 30rem } }`,
    html: '<section>Kalka</section>'
  }
  const wide = await importWebPage(page, { ...source, screen: 900 })
  expect(wide.styles('section')).toMatchObject({
    'font-size': '20px',
    'padding-left': '40px',
    width: '300px'
  })
  const narrow = await importWebPage(page, { ...source, screen: 640 })
  expect(narrow.styles('section')).toMatchObject({ width: '200px' })
})

test('reading a page takes nothing from the page of the app, nor leaves anything there', async ({
  page
}) => {
  await page.goto('/?test')
  const own = await page.addStyleTag({ content: '.card { width: 20px; opacity: 0.5 }' })
  const card = await page.evaluateHandle(() => {
    const element = document.createElement('article')
    element.className = 'card'
    return document.body.appendChild(element)
  })
  const drawn = () => card.evaluate((element) => getComputedStyle(element).width)
  const held = await page.locator('body > *').count()

  for (const measuredIn of ['iframe', 'shadow-root'] as const) {
    const imported = await importWebPage(page, {
      css: '.card { width: calc(10rem + 16px); box-shadow: 0 8px 24px #0f172a29 }',
      html: '<article class="card">Kalka</article>',
      measuredIn
    })
    expect(imported.styles('card')).toMatchObject({
      width: '176px',
      opacity: '1',
      'box-shadow': expect.stringContaining('rgba(15, 23, 42, 0.16)')
    })
    expect(await drawn()).toBe('20px')
  }
  await expect(page.locator('body > *')).toHaveCount(held)
  await own.dispose()
})

for (const where of ['beside it', 'inside it'] as const) {
  test(`a card becomes an auto layout frame, with its stylesheet ${where}`, async ({ page }) => {
    const css =
      'article { display: flex; flex-direction: column; gap: 14px; width: 300px; height: 160px; padding: 22px } h1 { margin: 0 }'
    const article = '<article><h1>Kalka</h1></article>'
    const imported = await importWebPage(
      page,
      where === 'beside it'
        ? { html: article, css }
        : {
            html: `<!doctype html><html><head><style>${css}</style></head><body>${article}</body></html>`
          }
    )
    // The padding comes on top of a declared size, as browsers have it by default.
    expect(imported.layer('article')).toMatchObject({
      type: 'FRAME',
      width: 344,
      height: 204,
      layoutMode: 'VERTICAL',
      itemSpacing: 14,
      paddingLeft: 22
    })
  })
}

test('an inline shorthand leaves none of the longhands a class set', async ({ page }) => {
  const imported = await importWebPage(page, {
    css: '.glass { width: 60px; height: 60px; border-radius: 24px; padding: 20px }',
    html: '<div class="glass" style="border-radius: 34px; padding: 4px">Pause</div>'
  })
  const [glass] = imported.layers
  expect(glass).toMatchObject({ cornerRadius: 34, width: 60 + 2 * 4 })
  expect(glass.style).not.toHaveProperty('border-top-left-radius')
  expect(glass.style).not.toHaveProperty('padding-top')
})

test('JSX dressed with Tailwind becomes the same layers, whoever compiles the classes', async ({
  page
}) => {
  await page.goto('/?test')
  const compiled = await compileTailwindCSS(CARD.split(' '))
  // A page has no file system to read Tailwind's own stylesheet from.
  const tailwind = await readFile(
    fileURLToPath(import.meta.resolve('tailwindcss/index.css')),
    'utf8'
  )
  const card = jsx('article', { class: CARD, children: jsx('h1', { children: 'Kalka' }) })
  const cards = await page.evaluate(
    async ([drawn, classes, css, tailwind]) => {
      const path = '/@id/@kalka/dom-css/browser'
      const importer: typeof Importer = await import(path)
      const graphs = [
        await importer.browserJSXToSceneGraph(drawn, { cssText: css }),
        await importer.browserJSXToSceneGraph(drawn, {
          tailwind: { classes, loadStylesheet: () => Promise.resolve(tailwind) }
        })
      ]
      return graphs.map((graph) => {
        const [first] = graph.getChildren(graph.getPages()[0].id)
        return { ...first, textPicture: null }
      })
    },
    [card, CARD, compiled, tailwind] as const
  )
  expect(cards).toEqual([expect.objectContaining(CARD_LAYER), expect.objectContaining(CARD_LAYER)])
})

test('the importer says it needs a browser where there is none', async () => {
  await expect(browserHTMLToSceneGraph('<p>Kalka</p>')).rejects.toThrow('a DOM document')
})
