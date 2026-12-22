import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { openTerminal } from '#cli-tests/helpers/terminal'

setDefaultTimeout(60_000)

const kalka = openTerminal()

const ARTICLE = '<article class="card"><h1>DOM/CSS card</h1><p>Imported from HTML.</p></article>'
const STYLES = `
  .card {
    display: flex; flex-direction: column; gap: 8px; width: 240px; padding: 24px;
    background: #ffffff; border: 1px solid #dddddd; border-radius: 16px;
  }
  h1 { font-size: 24px; }`

/** Imports a page to `output`, and checks what the command says of it. */
async function importPage(html: string, output: string, ...options: string[]) {
  const page = await kalka.write('page.html', html)
  const format = output.endsWith('.json') ? 'json' : 'fig'
  // A `.fig` is what the command writes unless it is told otherwise.
  if (format === 'json') options.push('--format', 'json')
  const said = await kalka.json(['import', page, ...options, '--output', output])
  const written = { format, output: kalka.path(output), pages: 1, rootElements: 1 }
  expect(said).toMatchObject(written)
}

/** The first element of an imported page, with the styles it resolved to. */
async function firstElement(output: string) {
  const { children } = JSON.parse(await kalka.text(output))
  return children[0]
}

describe('kalka import', () => {
  test.each(['card.json', 'missing/nested/card.json'])(
    'writes the page and its stylesheet as elements in %s',
    async (output) => {
      await importPage(ARTICLE, output, '--css', await kalka.write('card.css', STYLES))
      expect(await firstElement(output)).toMatchObject({
        tagName: 'article',
        computedStyle: { display: 'flex', width: '240px' }
      })
    }
  )

  test.each(['card.fig', 'missing/nested/card.fig'])('draws them in %s', async (output) => {
    await importPage(ARTICLE, output, '--css', await kalka.write('card.css', STYLES))
    const graph = await kalka.read(output)
    expect(graph.getPages()).toHaveLength(1)
    const types = new Map([...graph.getAllNodes()].map(({ name, type }) => [name, type]))
    expect(types.get('card')).toBe('FRAME')
    expect(types.get('DOM/CSS card')).toBe('TEXT')
  })

  test('reads the styles inside a page', async () => {
    const card = '.card { display: flex; gap: 10px; width: 280px; height: 140px; padding: 20px; }'
    const html = `<!doctype html><html><head><style>${card}</style></head><body>${ARTICLE}</body></html>`
    await importPage(html, 'embedded.json')
    expect(await firstElement('embedded.json')).toMatchObject({
      tagName: 'article',
      computedStyle: { width: '280px', gap: '10px' }
    })
  })

  test('compiles the Tailwind classes it is given', async () => {
    const classes = 'flex flex-col gap-2 w-60 p-6 rounded-xl bg-white'
    const html = `<article class="${classes}"><h1 class="text-2xl">Tailwind card</h1></article>`
    await importPage(html, 'tailwind.json', '--tailwind', classes)
    expect(await firstElement('tailwind.json')).toMatchObject({
      computedStyle: { display: 'flex', width: '240px' }
    })
  })
})
