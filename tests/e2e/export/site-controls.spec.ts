import { controlsScript } from '#dom-css/export/live'
import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'

/** The controls of an exported site, as its pages have them, run by the script that goes along. */
async function open(page: Page, body: string) {
  await page.setContent(
    `<!doctype html><style>[hidden]{display:none!important}</style>${body}<script>${controlsScript(body)}</script>`
  )
}

const TAB = (name: string, isActive: boolean) =>
  `<button role="tab" data-part="trigger" aria-selected="${isActive}" tabindex="${isActive ? 0 : -1}">${name}</button>`

test('a tab shows its panel, by the mouse and by the arrow keys', async ({ page }) => {
  await open(
    page,
    `<div data-control="tabs"><div role="tablist">${TAB('Profile', true)}${TAB('Billing', false)}</div>
      <div role="tabpanel" data-part="content">Who you are</div>
      <div role="tabpanel" data-part="content" hidden>What you pay</div></div>`
  )
  await page.getByRole('tab', { name: 'Billing' }).click()
  await expect(page.getByRole('tabpanel')).toHaveText('What you pay')
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Profile' })).toBeFocused()
  await expect(page.getByRole('tabpanel')).toHaveText('Who you are')
})

const QUESTION = (title: string, more = '') =>
  `<div data-control="collapsible" data-state="closed">
    <button data-part="trigger" aria-expanded="false">${title}</button>
    <div data-part="content" hidden>About ${title}${more}</div></div>`

test('one item of an accordion is open at a time, whatever is in it', async ({ page }) => {
  await open(
    page,
    `<div data-control="accordion">${QUESTION('Trial', QUESTION('Details'))}${QUESTION('Price')}</div>`
  )
  await page.getByRole('button', { name: 'Trial' }).click()
  await page.getByRole('button', { name: 'Details' }).click()
  await expect(page.getByText('About Details')).toBeVisible()
  await expect(page.getByText('About Trial')).toBeVisible()
  await page.getByRole('button', { name: 'Price' }).click()
  await expect(page.getByText('About Price')).toBeVisible()
  await expect(page.getByText('About Trial')).toBeHidden()
})

test('switches turn on and off, and one radio is chosen at a time', async ({ page }) => {
  const radio = (name: string) =>
    `<button role="radio" data-control="radio" aria-checked="false">${name}</button>`
  await open(
    page,
    `<button role="switch" data-control="switch" aria-checked="false">Wifi</button>
    <button role="switch" data-control="switch" data-disabled aria-checked="false">Radar</button>
    <div role="radiogroup" data-control="radioGroup">${radio('Basic')}${radio('Pro')}</div>`
  )
  const wifi = page.getByRole('switch', { name: 'Wifi' })
  await wifi.click()
  await expect(wifi).toBeChecked()
  await wifi.press('Space')
  await expect(wifi).not.toBeChecked()
  await page.getByRole('switch', { name: 'Radar' }).click()
  await expect(page.getByRole('switch', { name: 'Radar' })).not.toBeChecked()
  await page.getByRole('radio', { name: 'Basic' }).click()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('radio', { name: 'Pro' })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Basic' })).not.toBeChecked()
})

test('a slider and a number follow what is done to them', async ({ page }) => {
  await open(
    page,
    `<div data-control="slider" style="--fill:0"><input type="range" min="0" max="200" value="0"></div>
    <div data-control="numberField"><button data-part="increment">More</button>
      <input type="number" min="1" max="3" value="2"></div>`
  )
  const slider = page.getByRole('slider')
  await slider.fill('50')
  await expect(slider.locator('..')).toHaveCSS('--fill', '0.25')
  const more = page.getByRole('button', { name: 'More' })
  await more.click()
  await more.click()
  await expect(page.getByRole('spinbutton')).toHaveValue('3')
})

test('a menu opens under what opens it, and closes on a click elsewhere', async ({ page }) => {
  await open(
    page,
    `<button popovertarget="menu" data-offset="below" style="margin:40px">Menu</button>
    <div id="menu" popover style="border:0;padding:0">Pricing</div>`
  )
  const button = page.getByRole('button', { name: 'Menu' })
  await button.click()
  const [menu, opener] = [await page.locator('#menu').boundingBox(), await button.boundingBox()]
  expect(menu?.x).toBe(opener?.x)
  expect(menu?.y).toBe((opener?.y ?? 0) + (opener?.height ?? 0))
  await page.mouse.click(600, 500)
  await expect(page.getByText('Pricing')).toBeHidden()
})

test('a menu that opens under the pointer closes once it has left both', async ({ page }) => {
  await open(
    page,
    `<button data-opens="menu" data-opens-on="hover" data-opens-action="show" data-offset="below">Menu</button>
    <div id="menu" popover style="border:0;padding:0">Pricing</div>`
  )
  await page.getByRole('button', { name: 'Menu' }).hover()
  const entry = page.getByText('Pricing')
  await entry.hover()
  await expect(entry).toBeVisible()
  await page.mouse.move(600, 500)
  await expect(entry).toBeHidden()
})
