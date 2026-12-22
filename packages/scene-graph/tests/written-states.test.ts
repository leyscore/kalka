import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import {
  editWritten,
  elementStates,
  mayShowAtRest,
  newStateCase,
  pageElement,
  pageWidths,
  removeState,
  SceneGraph,
  setKeepsWrittenHTML,
  setStateValue,
  stateKey,
  writtenMarkup,
  type PageElement
} from '@kalka/scene-graph'

const PAGE = `<style>
  .a:hover { color: red; top: 0; }
  .b:hover { color: blue; }
  .a::before { content: "x"; }
  @media (max-width: 600px) { .a { color: green; } }
</style><p class="a b">One</p><p class="a">Two</p>`

function setup() {
  const graph = new SceneGraph()
  const artboard = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 1200,
    written: { html: PAGE }
  })
  const layer = graph.createNode('FRAME', artboard.id, { writtenElement: firstParagraph() })
  const target = pageElement(graph, layer)
  if (!target) throw new Error('The paragraph has no element')
  return { graph, artboard, layer, target }
}

/** The id of the page's first paragraph. */
function firstParagraph(): number {
  const shown = writtenMarkup({ html: PAGE }, 1200)
  return Number(/<p[^>]* data-kalka-element="(\d+)"/.exec(shown ?? '')?.[1])
}

const hoverOf = ({ element }: PageElement) => stateKey(newStateCase(element, { state: 'hover' }))

describe('the states of a page written as HTML', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('are read as one for each case, the last rule winning', () => {
    const { target } = setup()
    const states = elementStates(target)
    expect(states.map(({ values }) => values)).toContainEqual([
      { name: 'color', value: 'blue' },
      { name: 'top', value: '0' }
    ])
    expect(states).toHaveLength(3)
    expect(states.find(({ key }) => key === hoverOf(target))?.others).toBe(1)
  })

  test('are those of the element a text or a drawn mark is in', () => {
    const { graph, layer, target } = setup()
    const text = graph.createNode('TEXT', layer.id)
    expect(pageElement(graph, text)?.element).toBe(target.element)
    const loose = graph.createNode('FRAME', graph.getPages()[0].id)
    expect(pageElement(graph, loose)).toBeNull()
    setKeepsWrittenHTML(false)
    expect(pageElement(graph, layer)).toBeNull()
  })

  test('change where the value that wins is said', () => {
    const { target } = setup()
    const { html } = editWritten(target.artboard.written, (source) => {
      setStateValue(source, target.element, hoverOf(target), 'color', 'black')
      setStateValue(source, target.element, hoverOf(target), 'top', '1px')
    })
    expect(html).toBe(PAGE.replace('blue', 'black').replace('top: 0', 'top: 1px'))
  })

  test('lose a property in every rule that says it, and go with their last', () => {
    const { target } = setup()
    const key = hoverOf(target)
    const { html } = editWritten(target.artboard.written, (source) => {
      setStateValue(source, target.element, key, 'color', null)
    })
    expect(html).toBe(PAGE.replace('color: red; ', '').replace('\n  .b:hover { color: blue; }', ''))
    const without = editWritten(target.artboard.written, (source) => {
      removeState(source, target.element, key)
    })
    expect(without.html).not.toContain('hover')
    expect(without.html).toContain('max-width')
  })

  test('tell the widths a page has rules for, and whether they show', () => {
    const { target } = setup()
    const [width] = pageWidths(target.artboard.written)
    expect(width).toEqual({ query: '(max-width: 600px)', min: null, max: 600 })
    const phone = newStateCase(target.element, { media: width.query }, width)
    expect([mayShowAtRest(phone, 390), mayShowAtRest(phone, 1200)]).toEqual([true, false])
    expect(mayShowAtRest(newStateCase(1, { state: 'hover' }), 390)).toBe(false)
  })
})
