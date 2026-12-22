import { expect, test } from '@playwright/test'

import { importWebPage } from '#tests/helpers/editor/web-import'

test.describe('HTML import draws as the page does', () => {
  test('keeps what a stylesheet rule says that the layer fields cannot', async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<style>:root{--dot:#33aa33}.dots{width:200px;height:100px;background-image:radial-gradient(circle,var(--dot) 0 1px,transparent 1.5px);background-size:8px 8px;transition:opacity 1s}</style>
       <div class="dots"></div>`,
      screen: 800
    })
    const dots = imported.layer('dots')
    expect(dots.style['background-size']).toBe('8px 8px')
    // A variable stays with the page, so its value is kept as computed; motion is not kept.
    expect(dots.style['background-image']).toContain('radial-gradient')
    expect(dots.style['background-image']).not.toContain('var(')
    expect(dots.style.transition).toBeUndefined()
  })

  test('keeps a value a shorthand takes from a variable', async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<style>:root{--dots:radial-gradient(circle,#333 0 1px,transparent 1.5px)}.dots{width:200px;height:100px;background:var(--dots);background-size:8px 8px}</style>
       <div class="dots"></div>`,
      screen: 800
    })
    const dots = imported.layer('dots')
    expect(dots.style['background-image']).toContain('radial-gradient')
    expect(dots.style['background-image']).not.toContain('var(')
  })

  test('imports an inline SVG as the image it draws, its colors resolved', async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<div style="color:#2F5BEA"><svg width="24" height="24" viewBox="0 0 24 24" aria-label="Check"><path d="M5 12l4 4 10-10" fill="none" stroke="currentColor" stroke-width="2"/></svg></div>`,
      screen: 800
    })
    const svg = imported.layer('Check')
    expect(svg).toMatchObject({ height: 24, fills: [{ type: 'IMAGE' }] })
    expect(imported.layers.filter((layer) => layer.name === 'path')).toHaveLength(0)
  })

  test('places the words of a button taller than its line where the browser drew them', async ({
    page
  }) => {
    const imported = await importWebPage(page, {
      html: `<a style="display:block;width:160px;height:48px;line-height:48px;background:#000;color:#fff;font-size:16px;text-align:center">Play 10 more</a>`,
      screen: 800
    })
    const label = imported.layers.find((layer) => layer.type === 'TEXT')
    expect(label?.text).toBe('Play 10 more')
    // The line is 48px tall and its words sit in its middle, not at the top of the box.
    const middle = (label?.y ?? 0) + (label?.height ?? 0) / 2
    expect(middle).toBeGreaterThan(22)
    expect(middle).toBeLessThan(26)
  })

  test('keeps an open details element open, and leaves out what a closed one hides', async ({
    page
  }) => {
    const imported = await importWebPage(page, {
      html: `<details open><summary>Shown question</summary><p>Shown answer</p></details>
       <details><summary>Closed question</summary><p>Hidden answer</p></details>`,
      screen: 800
    })
    const texts = imported.words
    expect(texts).toEqual(
      expect.arrayContaining(['Shown question', 'Shown answer', 'Closed question'])
    )
    expect(texts).not.toContain('Hidden answer')
  })

  test('keeps text for screen readers only as a hidden layer', async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<div style="position:relative;padding:20px"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Feature</span>Shown</div>`,
      screen: 800
    })
    expect(imported.layers.find((layer) => layer.text === 'Feature')?.visible).toBe(false)
  })

  test('measures a scaled container before its scale, which it keeps', async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<div style="position:relative;width:400px;height:200px"><div class="zoomed" style="position:absolute;left:0;top:0;width:200px;height:100px;transform:scale(2);transform-origin:0 0"><div class="inner" style="position:absolute;left:10px;top:10px;width:50px;height:20px;background:#000"></div></div></div>`,
      screen: 800
    })
    const zoomed = imported.layer('zoomed')
    expect(zoomed).toMatchObject({ width: 200, height: 100 })
    expect(zoomed.style.transform).toBe('scale(2)')
    expect(imported.layer('inner')).toMatchObject({
      x: 10,
      y: 10,
      width: 50
    })
  })

  test('places a child of a bordered box from inside its border, as CSS does', async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<div class="card" style="position:relative;width:300px;height:200px;border:4px solid #000"><div class="badge" style="position:absolute;left:20px;top:30px;width:40px;height:20px;background:#f00"></div></div>`,
      screen: 800
    })
    // Its insets count from inside the border, and a layer's place from the frame's corner.
    expect(imported.layer('badge')).toMatchObject({ x: 24, y: 34 })
  })

  test('places a translated layer where the layout put it, keeping its translation', async ({
    page
  }) => {
    const imported = await importWebPage(page, {
      html: `<div style="position:relative;width:400px;height:200px"><div class="bar" style="position:absolute;left:50%;bottom:20px;transform:translateX(-50%);width:100px;height:40px;background:#000"></div></div>`,
      screen: 800
    })
    const bar = imported.layer('bar')
    expect(bar).toMatchObject({ x: 200, y: 140 })
    expect(bar.style.transform).toBe('translateX(-50%)')
  })

  test("draws a field's placeholder, or its value, as the page shows it", async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<style>input::placeholder{color:#888}</style><div style="padding:20px"><input style="width:300px;height:40px;padding:0 12px;border:1px solid #ccc;font-size:15px" placeholder="Describe a page"><input style="width:300px;height:40px;padding:0 12px;font-size:15px" value="Sam"></div>`,
      screen: 800
    })
    const texts = imported.words
    expect(texts).toEqual(expect.arrayContaining(['Describe a page', 'Sam']))
  })

  test("draws a drop-down's chosen option and a text area's placeholder", async ({ page }) => {
    const imported = await importWebPage(page, {
      html: `<div style="padding:20px"><select style="width:160px;height:36px"><option>English</option><option selected>Français</option></select><textarea style="width:300px;height:80px" placeholder="Add a comment"></textarea></div>`,
      screen: 800
    })
    const texts = imported.words
    expect(texts).toEqual(expect.arrayContaining(['Français', 'Add a comment']))
    expect(texts).not.toContain('English')
  })

  test('places the children of a display: contents element from the box around it', async ({
    page
  }) => {
    const imported = await importWebPage(page, {
      html: `<div style="height:300px"></div><div class="card" style="position:relative;width:300px;height:200px"><div style="display:contents"><div class="note" style="position:absolute;left:20px;top:30px;width:40px;height:20px;background:#f00"></div></div></div>`,
      screen: 800
    })
    expect(imported.layer('note')).toMatchObject({ x: 20, y: 30 })
  })

  test("carries the page's embedded web font into an inline SVG's text", async ({ page }) => {
    const font = 'data:font/woff2;base64,AAAA'
    const imported = await importWebPage(page, {
      html: `<style>@font-face{font-family:"Brand";src:url(${font}) format("woff2")}@font-face{font-family:"Other";src:url(${font}) format("woff2")}</style><svg width="200" height="60" viewBox="0 0 200 60" aria-label="Wordmark"><text x="0" y="50" font-family="Brand" font-size="40">Kalka</text></svg>`,
      screen: 800
    })
    const markup = imported.layer('Wordmark').picture
    expect(markup).toContain('@font-face')
    expect(markup).toContain('Brand')
    expect(markup).not.toContain('Other')
  })
})
