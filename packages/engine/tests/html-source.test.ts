import { describe, expect, test } from 'bun:test'

import { HTMLSource, setEngineEnabled } from '../src'

const PAGE = `\uFEFF<style>
  .card { color: var(--ink) } /* été */
  .card:hover { opacity: .8 }
</style>
<div class="card" data-track='go'>Café <b>noir</b></div>
`

function read(html: string): HTMLSource {
  const source = HTMLSource.create(html)
  if (!source) throw new Error('The engine did not load')
  return source
}

/** The id `shown` marks the first element of a kind with. */
function idOf(source: HTMLSource, tag: string): number {
  const id = new RegExp(`<${tag} k="(\\d+)"`).exec(source.shown('k', { height: 900 }))?.[1]
  if (!id) throw new Error(`No <${tag}>`)
  return Number(id)
}

describe('HTMLSource', () => {
  test('gives back the text it was given', () => {
    expect(read(PAGE).text).toBe(PAGE)
    expect(read('').text).toBe('')
  })

  test('tells its rules, changes one and adds another beside it', () => {
    const source = read(PAGE)
    expect(source.rules()).toEqual([
      {
        selector: '.card',
        around: [],
        declarations: [{ name: 'color', value: 'var(--ink)', important: false }]
      },
      {
        selector: '.card:hover',
        around: [],
        declarations: [{ name: 'opacity', value: '.8', important: false }]
      }
    ])
    expect(source.edit({ op: 'rule', id: 1, name: 'opacity', value: '.5' })).toBeUndefined()
    expect(
      source.edit({ op: 'add-rule', id: 0, selector: '.card:focus', name: 'top', value: '1px' })
    ).toBeUndefined()
    expect(source.text).toBe(
      PAGE.replace('.8', '.5').replace(
        '.card { color: var(--ink) }',
        '.card { color: var(--ink) }\n  .card:focus { top: 1px; }'
      )
    )
    expect(source.edit({ op: 'rule', id: 9, name: 'top', value: '0' })).toBe('not-found')
  })

  test('changes only what an edit is about', () => {
    const source = read(PAGE)
    const card = idOf(source, 'div')
    expect(source.edit({ op: 'style', id: card, name: 'padding', value: '8px' })).toBeUndefined()
    expect(
      source.edit({ op: 'attribute', id: idOf(source, 'b'), name: 'title', value: 'a "b"' })
    ).toBeUndefined()
    expect(idOf(source, 'div')).toBe(card)
    expect(source.text).toBe(
      PAGE.replace("'go'", `'go' style="padding: 8px;"`).replace(
        '<b>',
        '<b title="a &quot;b&quot;">'
      )
    )
  })

  test('says why it refuses an edit and stays as it was', () => {
    const source = read(PAGE)
    expect(source.edit({ op: 'remove', id: 999 })).toBe('not-found')
    expect(
      source.edit({ op: 'insert', id: idOf(source, 'b'), before: null, html: '</b></div>' })
    ).toBe('misread')
    expect(source.text).toBe(PAGE)
  })

  test('keeps pages apart and is undefined without the engine', () => {
    const first = read('<p>1</p>')
    const second = read('<p>2</p>')
    first.dispose()
    expect(read('<p>3</p>').text).toBe('<p>3</p>')
    expect(second.text).toBe('<p>2</p>')
    setEngineEnabled(false)
    try {
      expect(HTMLSource.create('<p>')).toBeUndefined()
    } finally {
      setEngineEnabled(true)
    }
  })
})
