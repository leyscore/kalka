import { describe, expect, test } from 'bun:test'

import { shopifyTheme } from '#dom-css/export'

import { siteOf } from './rebuilt'
import { bodyOf, Storefront } from './storefront'

const link = (href: string, label: string, isHere: boolean) =>
  `<a href="${href}"${isHere ? ' class="here" aria-current="page"' : ''}>${label}</a>`

const header = (here: string) =>
  `<header class="top"><b>Nimbus</b>${link('/', 'Home', here === 'index')}${link('/plans', 'Plans', here === 'plans')}</header>`

const card = (title: string, text: string) =>
  `<article class="card"><h3>${title}</h3><p>${text}</p><a href="/plans">Read</a></article>`

const cards = (inner: string) =>
  `<section class="cards"><h2>Why us</h2><div class="grid">\n${inner}\n</div></section>`

const CARDS = [
  card('Fast', 'In {{ 5 }} ms'),
  card('Sure', 'Never &amp; it\'s "ever"'),
  card('Small', '{% one %} file')
].join('\n')

const FOOTER = '<footer><p>Made by us</p></footer><script>window.a = {{ b: 1 }}</script>'

const HOME = `${header('index')}<main class="home"><h1>Weather <i>now</i></h1>${cards(CARDS)}</main>${FOOTER}`
const PLANS = `${header('plans')}<main class="plans"><h1>Plans</h1><p>Pick one.</p></main>${FOOTER}`

async function storeOf(bodies: Record<string, string>, css = '') {
  const files = shopifyTheme(await siteOf(bodies, { css }))
  return { files, store: new Storefront(files) }
}

describe('a Shopify theme', () => {
  test('draws each page as it was designed', async () => {
    const { store } = await storeOf({ index: HOME, plans: PLANS })
    expect(await store.body('index')).toBe(bodyOf(HOME))
    expect(await store.body('plans')).toBe(bodyOf(PLANS))
  })

  test('has the parts of a page as sections, whose words a merchant can change', async () => {
    const { store } = await storeOf({ index: HOME, plans: PLANS })
    const { wrapper, sections, order } = store.template('index')
    expect(wrapper).toBe('main.home')
    expect(order).toEqual(['home-content', 'cards'])
    expect(sections['home-content'].settings).toEqual({ title: 'Weather', text: 'now' })
    expect(store.schema('cards')).toMatchObject({ tag: 'section', class: 'cards' })
  })

  test('names a section after its layer, or its page when nothing in the design names it', async () => {
    const { store } = await storeOf({
      index: '<div class="box-2 website-home"><p>One</p><p>Two</p></div>',
      plans: '<div class="box-3"><a href="/">Back</a><p>Three</p></div>'
    })
    expect(store.template('index').order).toEqual(['website-home'])
    expect(store.schema('website-home').name).toBe('Website home')
    expect(store.template('page.plans').order).toEqual(['plans'])
  })

  test('has cards that are side by side as blocks, to add, move and take away', async () => {
    const { store } = await storeOf({ index: HOME })
    const { blocks = {}, block_order } = store.template('index').sections.cards
    expect(block_order).toEqual(['card_1', 'card_2', 'card_3'])
    expect(blocks.card_2.settings).toEqual({ title: 'Sure', text: 'Never & it\'s "ever"' })
    expect(store.schema('cards').blocks?.[0].settings.map(({ id }) => id)).toEqual([
      'title',
      'text'
    ])
  })

  test.each<Record<string, string>>([{ index: HOME, plans: PLANS }, { index: HOME }])(
    'has the header and the footer in the layout, for the pages of the store too',
    async (bodies) => {
      const { store } = await storeOf(bodies)
      const layout = store.file('layout/theme.liquid')
      expect(layout).toContain(
        "{% section 'header' %}{{ content_for_layout }}{% section 'footer' %}"
      )
      expect(store.schema('header').presets).toBeUndefined()
      expect(await store.body('index')).toBe(bodyOf(HOME))
    }
  )

  test('keeps a page whole when boxes around its parts would take rules from them', async () => {
    const css = 'body > main{color:red}'
    const plans = PLANS.replace('<main ', '<main data-name="plans" ')
    const { files, store } = await storeOf({ index: HOME, plans }, css)
    const templates = files.flatMap(({ path }) =>
      /^templates\/(?:index|page\.)/.test(path) ? path : []
    )
    expect(templates.toSorted()).toEqual([
      'templates/index.json',
      'templates/page.liquid',
      'templates/page.plans.liquid'
    ])
    expect(await store.body('plans')).toBe(bodyOf(plans))
  })

  test('has sections that are deep in a page where its markup has them', async () => {
    const section = (name: string) =>
      `<section class="${name}"><h2>${name}</h2>${'<p>One</p><ul><li>Two</li></ul>'.repeat(3)}</section>`
    const home = `<div class="screen"><i class="glow"></i><main>${section('first')}${section('second')}</main></div>`
    const { store } = await storeOf({ index: home })
    const template = store.file('templates/index.liquid')
    expect(template).toContain("<main>{% section 'first' %}{% section 'second' %}</main>")
    expect(store.schema('first').settings).toHaveLength(7)
    expect(await store.body('index')).toBe(bodyOf(home))
  })

  test('has its pictures in one folder, for a merchant to replace', async () => {
    const pixel =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const { files, store } = await storeOf(
      { index: `<section class="hero"><img src="${pixel}" alt="Us"></section>` },
      `.hero{background:url(${pixel})}`
    )
    const [image] = files.flatMap(({ path }) => (path.endsWith('.png') ? path : []))
    expect(image).toMatch(/^assets\/[\da-f]+\.png$/)
    expect(await store.body('index')).toContain(`src="/${image}"`)
    expect(store.file('assets/global.css')).toContain(`url(${image.replace('assets/', '')})`)
    expect(store.schema('hero').settings).toMatchObject([{ type: 'image_picker', id: 'image' }])
  })

  test('loads the script of its controls on every page, when the design has any', async () => {
    const site = await siteOf({ index: HOME })
    const store = new Storefront(shopifyTheme({ ...site, script: 'run()' }))
    expect(store.file('assets/controls.js')).toBe('run()')
    expect(await store.raw('index')).toContain('<script src="/assets/controls.js" defer></script>')
    expect((await storeOf({ index: HOME })).store.file('layout/theme.liquid')).not.toContain(
      'controls.js'
    )
  })

  test('says which pages to create, which a theme cannot hold', async () => {
    const { store } = await storeOf({ index: HOME, plans: PLANS })
    expect(store.file('README.md')).toContain('| plans | `plans` | `plans` |')
    expect((await storeOf({ index: HOME })).store.file('README.md')).not.toContain('Handle')
  })
})
