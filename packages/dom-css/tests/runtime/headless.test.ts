import { describe, expect, test } from 'bun:test'

import {
  createCSSRuntime,
  createHeadlessCSSRuntime,
  exportHTMLBundle,
  serializeHTML
} from '#dom-css/index'

import { elementAt, pageOf } from '../layers'

const tag = pageOf({
  type: 'element',
  tagName: 'div',
  attrs: { class: 'tag', 'data-id': 'n1' },
  inlineStyle: { display: 'flex', padding: '16px', gap: '8px', 'background-color': 'white' },
  children: [{ type: 'text', text: 'New' }]
})

describe('without a browser', () => {
  const headless = createHeadlessCSSRuntime()

  test('the runtime chosen is the headless one', () => {
    // The one of browsers needs a page, and throws here.
    const { parseHTML } = createCSSRuntime()

    expect(serializeHTML(parseHTML('<i class="tag" data-id="n1">New</i>'))).toBe(
      '<i class="tag" data-id="n1">New</i>'
    )
  })

  test('HTML is parsed with its attributes, inline styles and text', () => {
    const parsed = headless.parseHTML(
      '<section class="tag" style="width: 32px; color: rgb(1, 2, 3)">New</section>'
    )

    expect(elementAt(parsed, 0)).toMatchObject({
      tagName: 'section',
      attrs: { class: 'tag' },
      inlineStyle: { width: '32px', color: 'rgb(1, 2, 3)' },
      children: [{ type: 'text', text: 'New' }]
    })
  })

  test('a semicolon inside a URL ends no declaration', () => {
    const picture = "url('data:image/svg+xml;utf8,<svg></svg>')"
    const parsed = headless.parseHTML(`<i style="background-image: ${picture}; width: 32px"></i>`)

    expect(elementAt(parsed, 0).inlineStyle).toEqual({
      'background-image': picture,
      width: '32px'
    })
  })

  test('the blanks between tags are not text', () => {
    expect(headless.parseHTML('<ul>\n  <li>One</li>\n</ul>\n').children).toMatchObject([
      { tagName: 'ul', children: [{ tagName: 'li', children: [{ text: 'One' }] }] }
    ])
  })

  test('a gap may be written for rows and columns at once', async () => {
    const styled = await headless.computeStyles(
      headless.parseHTML('<ul style="gap: 20px 12px"></ul><ol style="gap: 8px"></ol>'),
      ''
    )
    expect(elementAt(styled, 0).computedStyle).toMatchObject({
      'row-gap': '20px',
      'column-gap': '12px'
    })
    expect(elementAt(styled, 1).computedStyle).toMatchObject({
      'row-gap': '8px',
      'column-gap': '8px'
    })
  })

  test('the more specific rule wins, and children inherit the color it sets', async () => {
    const styled = await headless.computeStyles(
      headless.parseHTML(
        '<article id="first" class="post"><header><h1 class="name">Ada</h1></header></article>'
      ),
      `
        #first { width: 320px; background: white; }
        .post { width: 300px; color: teal; }
        article { width: 200px; color: navy; padding: 8px 16px; }
        article.post > header { gap: 12px; }
        article > .name { font-size: 99px; }
        .post .name { font-size: 24px; }
        #second { color: red; }
      `
    )

    expect(elementAt(styled, 0).computedStyle).toMatchObject({
      width: '320px',
      color: 'teal',
      'padding-top': '8px',
      'padding-right': '16px',
      'background-color': 'white'
    })
    expect(elementAt(styled, 0, 0).computedStyle).toMatchObject({
      gap: '12px',
      color: 'teal'
    })
    expect(elementAt(styled, 0, 0, 0).computedStyle).toMatchObject({
      'font-size': '24px',
      color: 'teal'
    })
  })
})

describe('HTML is written', () => {
  test('with inline styles, or with the Tailwind classes that say the same', () => {
    expect(serializeHTML(tag)).toBe(
      '<div class="tag" data-id="n1" style="display: flex; padding: 16px; gap: 8px; background-color: white">New</div>'
    )
    expect(serializeHTML(tag, { style: 'tailwind' })).toBe(
      '<div class="tag flex p-4 gap-2 bg-white" data-id="n1">New</div>'
    )
  })

  test.each([undefined, 'tailwind'] as const)(
    'as a page that loads nothing to be styled (%p)',
    async (style) => {
      const bundle = await exportHTMLBundle(tag, { html: 'standalone', style })
      const page = String(bundle.files[0]?.content)

      expect(page).toStartWith('<!doctype html>')
      expect(page).toContain('New')
      expect(page).toContain('<style>')
      expect(page).not.toContain('data-kalka-html')
      expect(page).not.toContain('@tailwindcss/browser')
    }
  )
})
