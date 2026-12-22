import { afterAll, describe, expect, test } from 'bun:test'

import {
  disclosureSet,
  emailField,
  itemsOf,
  numberField,
  radioGroup,
  slider,
  switchSet
} from '#dom-css-tests/behaviours/library'
import { component, draw } from '#dom-css-tests/drawing'
import { cssRules } from '#dom-css-tests/helpers'
import { exportStorybook } from '#dom-css/index'

import { attributes, openVue, type Generated } from './apps'

const app = await openVue()
afterAll(() => app.close())

/** The style block of a component's file, which only applies to it, by selector. */
function scopedRules({ files }: Generated, path: string) {
  const [, css = ''] = files.get(path)?.split('<style scoped>') ?? []
  return cssRules(css.replace('</style>', ''))
}

test('a component is one file, with its classes in it', async () => {
  const { files, html } = await app.generate(switchSet())
  expect([...files.keys()].sort()).toEqual(['Switch.stories.ts', 'Switch.vue'])
  expect(attributes(await html(), /role="switch"/, 'class')).toEqual(['switch'])
})

test('what a closed disclosure holds is in the page, but hidden', async () => {
  const { html } = await app.generate(disclosureSet())
  const content = async (props = {}) =>
    (await html(props)).match(/<div class="disclosure__content"[^>]*>/)?.[0]
  expect(await content()).toContain(' hidden ')
  expect(await content({ open: true })).not.toContain(' hidden ')
  expect(attributes(await html({ open: true }), /data-state="open"/, 'class')[0]).toBe('disclosure')
})

describe('the item of a group', () => {
  test('says what its label property does, even before its layer says it', async () => {
    const group = radioGroup()
    const team = itemsOf(group)[2]
    group.graph.updateNode(team.id, {
      componentPropertyAssignments: { ...team.componentPropertyAssignments, label: 'Scale' }
    })
    const { html } = await app.generate(group)
    expect(await html({ value: 'scale' })).toContain('Scale')
  })

  test('says what its layer does when the property is not assigned', async () => {
    const group = radioGroup()
    const { graph } = group
    const team = itemsOf(group)[2]
    graph.updateNode(team.id, { componentPropertyAssignments: {} })
    for (const layer of graph.getChildren(team.id))
      if (layer.type === 'TEXT') graph.updateNode(layer.id, { text: 'Enterprise' })

    const { html } = await app.generate(group)
    const chosen = await html({ value: 'enterprise' })
    expect(chosen).toContain('Enterprise')
    expect(chosen).not.toContain('Team')
    expect(attributes(chosen, /^<button.*aria-checked="true"/, 'value')).toEqual(['enterprise'])
  })

  test('has another file name when a component has its name', async () => {
    const { graph } = radioGroup()
    draw(graph, graph.getPages()[0].id, component('PlanItem'))
    const files = await exportStorybook(graph, { framework: 'vue' })
    expect(files.map(({ path }) => path)).toEqual(
      expect.arrayContaining(['PlanItem.stories.ts', 'PlanItem2.vue'])
    )
    const group = files.find(({ path }) => path === 'Plan.vue')
    expect(String(group?.content)).toContain(app.importOf('PlanItem2'))
  })
})

describe('the styles of a control', () => {
  test('leave the thumb and range of a slider where Reka puts them', async () => {
    const generated = await app.generate(slider())
    expect(attributes(await generated.html(), /volume__range/, 'style')).toEqual([
      'left:0%;right:40%;'
    ])
    const rules = scopedRules(generated, 'Volume.vue')
    const thumb = rules.get('.volume .volume__thumb')
    expect(thumb).toMatchObject({ 'box-sizing': 'border-box' })
    expect(thumb).not.toHaveProperty('left')
    expect(rules.get('.volume .volume__range')).toBeDefined()
    expect(rules.get('.volume .volume__range')).not.toHaveProperty('width')
    // Reka's root is a span, which would not take the size of the design.
    expect(rules.get('.volume')).toMatchObject({ display: 'block' })
  })

  test('make a number field as wide as what is in it', async () => {
    const generated = await app.generate(numberField())
    const value = async (props = {}) => attributes(await generated.html(props), /^<input/, 'value')
    expect(await value()).toContain('2')
    expect(await value({ value: 7 })).toContain('7')
    expect(scopedRules(generated, 'Quantity.vue').get('.quantity')?.width).toBe('fit-content')
  })

  test('give a field its empty look as placeholder, and its filled look as words', async () => {
    const generated = await app.generate(emailField())
    const empty = await generated.html()
    expect(attributes(empty, /^<input/, 'placeholder')).toEqual(['Email'])
    expect(empty).not.toContain('ada@example.com')
    const filled = await generated.html({ value: 'grace@example.com' })
    expect(attributes(filled, /^<input/, 'value')).toEqual(['grace@example.com'])

    const colors = new Map<string, string | undefined>()
    for (const [selector, { color }] of scopedRules(generated, 'Email.vue')) {
      if (/^\.email \.email__value[^:]*$/.test(selector)) colors.set('words', color)
      if (selector.endsWith('::placeholder')) colors.set('placeholder', color)
    }
    expect(Object.fromEntries(colors)).toEqual({ words: '#121726', placeholder: '#9CA3B0' })
  })
})
