import { describe, expect, test } from 'bun:test'

import { classifySampleText, createEditor, planSampleFill } from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'

const NOW = new Date('2026-12-16T10:00:00Z')

/** A list of three review cards, each with an author, a rating, a date, a text and a button. */
function reviews() {
  const graph = new SceneGraph()
  const editor = createEditor({ graph })
  const page = editor.state.currentPageId
  const screen = graph.createNode('FRAME', page, { name: 'Product page' })
  const list = graph.createNode('FRAME', screen.id, { name: 'Reviews' })
  const cards = [0, 1, 2].map((index) => {
    const card = graph.createNode('FRAME', list.id, { name: `Card ${index}` })
    const author = graph.createNode('TEXT', card.id, {
      name: 'Author',
      text: 'John Doe',
      fontSize: 14
    })
    const rating = graph.createNode('TEXT', card.id, {
      name: 'Rating',
      text: '4.5/5',
      fontSize: 14
    })
    const date = graph.createNode('TEXT', card.id, { text: 'Mar 3, 2026', fontSize: 12 })
    const body = graph.createNode('TEXT', card.id, {
      text: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do eiusmod.',
      fontSize: 14
    })
    const button = graph.createNode('TEXT', card.id, { text: 'Helpful', fontSize: 12 })
    return { card, author, rating, date, body, button }
  })
  return { graph, editor, screen, list, cards }
}

describe('reading what a text holds', () => {
  test('tells data from labels by its characters and its layer name', () => {
    const kind = (text: string, name = text) => classifySampleText({ text, name })
    expect(kind('ada@example.com')).toBe('email')
    expect(kind('$49.00')).toBe('price')
    expect(kind('49,90 €')).toBe('price')
    expect(kind('12 reviews')).toBe('count')
    expect(kind('4.8/5')).toBe('rating')
    expect(kind('★★★★☆')).toBe('stars')
    expect(kind('2 days ago')).toBe('relative')
    expect(kind('il y a 3 h')).toBe('relative')
    expect(kind('12/03/2026')).toBe('date')
    expect(kind('14:30')).toBe('time')
    expect(kind('+33 6 12 34 56 78')).toBe('phone')
    expect(kind('#10234')).toBe('code')
    expect(kind('Sarah Connor')).toBe('person')
    expect(kind('Ada Lovelace', 'Author')).toBe('person')
    expect(kind('Add to cart')).toBeNull()
    expect(kind('Sign in')).toBeNull()
  })
})

describe('filling with examples', () => {
  test('gives each list item its own record and leaves labels alone', () => {
    const { graph, list, cards } = reviews()
    const plan = planSampleFill(graph, [list.id], { seed: 7, locale: 'en', now: NOW })
    const authors = cards.map(({ author }) => plan.texts.get(author.id))
    expect(new Set(authors).size).toBe(3)
    for (const author of authors) expect(author).toMatch(/^\p{Lu}\p{L}+ \p{Lu}[\p{L}'-]+$/u)
    for (const { rating, body, button, date } of cards) {
      expect(plan.texts.get(rating.id)).toMatch(/^\d\.\d\/5$/)
      expect(plan.texts.get(body.id)).not.toMatch(/lorem/i)
      expect(plan.texts.get(date.id)).toMatch(/^[A-Z][a-z]{2} \d{1,2}, 2026$/)
      expect(plan.texts.has(button.id)).toBe(false)
    }
    expect(graph.getNode(cards[0]?.author.id ?? '')?.text).toBe('John Doe')
  })

  test('replays the same examples from the same seed, and new ones from another', () => {
    const { graph, list } = reviews()
    const first = planSampleFill(graph, [list.id], { seed: 3, now: NOW })
    const again = planSampleFill(graph, [list.id], { seed: 3, now: NOW })
    const other = planSampleFill(graph, [list.id], { seed: 4, now: NOW })
    expect([...again.texts]).toEqual([...first.texts])
    expect([...other.texts]).not.toEqual([...first.texts])
  })

  test('keeps how a design writes numbers', () => {
    const graph = new SceneGraph()
    const editor = createEditor({ graph })
    const card = graph.createNode('FRAME', editor.state.currentPageId, { name: 'Card' })
    const euro = graph.createNode('TEXT', card.id, { text: '1 249,90 €' })
    const dollars = graph.createNode('TEXT', card.id, { text: '$49/mo' })
    const plan = planSampleFill(graph, [card.id], { seed: 2, now: NOW })
    expect(plan.texts.get(euro.id)).toMatch(/^\d{1,3}( \d{3})?,\d{2} €$/)
    expect(plan.texts.get(dollars.id)).toMatch(/^\$\d+\/mo$/)
  })

  test('writes French examples for a French design', () => {
    const graph = new SceneGraph()
    const editor = createEditor({ graph })
    const page = editor.state.currentPageId
    const list = graph.createNode('FRAME', page, { name: 'Liste' })
    const items = [0, 1].map(() => {
      const item = graph.createNode('FRAME', list.id, { name: 'Article' })
      graph.createNode('TEXT', item.id, { text: 'Le titre de la carte', fontSize: 20 })
      return graph.createNode('TEXT', item.id, { name: 'Statut', text: 'Statut', fontSize: 12 })
    })
    const plan = planSampleFill(graph, [list.id], { seed: 1, locale: 'en', now: NOW })
    for (const status of items)
      expect([
        'Actif',
        'En attente',
        'Payé',
        'Expédié',
        'En revue',
        'Brouillon',
        'Terminé',
        'En retard'
      ]).toContain(plan.texts.get(status.id) ?? '')
  })

  test('hard cases put very long and very short text, zero and 999+', () => {
    const { graph, list, cards } = reviews()
    const counter = graph.createNode('TEXT', cards[0]?.card.id ?? '', { text: '12 replies' })
    const plan = planSampleFill(graph, [list.id], { scenario: 'hard', seed: 1, now: NOW })
    const authors = cards.map(({ author }) => plan.texts.get(author.id) ?? '')
    expect(authors.some((name) => name.length > 30)).toBe(true)
    expect(authors.some((name) => name.length <= 2)).toBe(true)
    expect(plan.texts.get(counter.id)).toBe('999+ replies')
  })

  test('an empty list hides its items', () => {
    const { graph, list, cards } = reviews()
    const plan = planSampleFill(graph, [list.id], { scenario: 'empty' })
    expect(plan.hidden).toEqual(cards.map(({ card }) => card.id))
  })

  test('fills the selection in one undo step', () => {
    const { graph, editor, list, cards } = reviews()
    const author = cards[0]?.author.id ?? ''
    const changed = editor.fillWithExamples([list.id], { seed: 5, now: NOW })
    expect(changed).toBeGreaterThan(6)
    expect(graph.getNode(author)?.text).not.toBe('John Doe')
    editor.undoAction()
    expect(graph.getNode(author)?.text).toBe('John Doe')
  })
})
