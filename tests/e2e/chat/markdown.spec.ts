import { toUint8Array } from 'js-base64'

import { expect, test } from '#tests/helpers/chat/fixture'

/** The smallest picture there is. */
const PIXEL = Buffer.from(
  toUint8Array(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/69cbGAAAAABJRU5ErkJggg=='
  )
)

test('a finished reply no longer waits for more, and its code is colored', async ({
  configuredChat: chat
}) => {
  await chat.submit('Show a code block')
  const reply = chat.assistantMessage().locator('.markdown-content')
  await expect(reply).toHaveAttribute('data-markdown-mode', 'static')
  await expect(reply.locator('.shiki')).toBeVisible()
})

test('code takes the colors of the theme, on the field color of the app', async ({
  configuredChat: chat
}) => {
  await chat.submit('Show a code block')
  const reply = chat.assistantMessage().locator('.markdown-content')
  const code = reply.locator('.shiki')
  const keyword = code.locator('span').filter({ hasText: /^const$/ })

  /** The colors in a theme, once the code sits on that theme's field color. */
  const colorsIn = async (theme: 'light' | 'dark') => {
    await chat.setTheme(theme)
    await expect(reply).toHaveClass(new RegExp(theme))
    const field = await chat.input.evaluate(() => {
      const sample = document.body.appendChild(document.createElement('i'))
      sample.style.background = 'var(--color-input)'
      const { backgroundColor } = getComputedStyle(sample)
      sample.remove()
      return backgroundColor
    })
    await expect(code).toHaveCSS('background-color', field)
    return { field, keyword: await keyword.evaluate((word) => getComputedStyle(word).color) }
  }

  const dark = await colorsIn('dark')
  const light = await colorsIn('light')
  expect(light.field).not.toBe(dark.field)
  expect(light.keyword).not.toBe(dark.keyword)
})

test('a reply cannot run a script or load a picture from another site', async ({
  configuredChat: chat,
  page
}) => {
  const own = new URL('/assets/approved.png', page.url()).href
  await page.route(own, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }))
  await chat.submit('Show unsafe Markdown')

  const reply = chat.assistantMessage()
  await expect(reply.getByRole('link', { name: 'safe', exact: true })).toHaveAttribute(
    'href',
    'https://kalka.design/'
  )
  await expect(reply.getByRole('img', { name: 'approved', exact: true })).toHaveAttribute(
    'src',
    own
  )
  await expect(reply.locator('a[href^="javascript:"], img[src^="data:"]')).toHaveCount(0)
  for (const foreign of ['unapproved', 'insecure']) {
    await expect(reply.getByRole('img', { name: foreign })).toHaveCount(0)
  }
})

test('a table is set like the text around it and can only be copied', async ({
  configuredChat: chat
}) => {
  await chat.submit('Show a markdown table')
  const reply = chat.assistantMessage()
  const cell = reply.getByRole('cell', { name: 'Free', exact: true })
  await expect(cell).toHaveCSS('font-weight', '400')
  await expect(cell).toHaveCSS('font-size', '12px')
  await expect(reply.locator('[data-stream-markdown="table-controls"] button')).toHaveCount(1)
  // A link comes without the icon of its site, which that site would be asked for.
  await expect(reply.getByRole('link', { name: 'the guide' })).toBeVisible()
  await expect(reply.locator('[data-stream-markdown="link-favicon"]')).toHaveCount(0)
})
