import { expect, test } from '@playwright/test'

import { usePanel, type PanelBench } from '#tests/helpers/panel'
import { propertySection } from '#tests/helpers/properties'

/** An instance of the Card drawn by `buildCard`, on the page and selected. */
let card = ''

const bench = usePanel('/', async (opened) => {
  card = await buildCard(opened)
})

/** The four kinds of property a component can have, by id. */
const PROPERTY = { state: '30:1', label: '30:2', badge: '30:3', icon: '30:4' }

/** Two icons, and a Card in two states whose text, badge and icon are its properties. */
async function buildCard(opened: PanelBench) {
  const [icon] = await opened.sketch(
    { type: 'COMPONENT', name: 'Icon A', children: [{ type: 'RECTANGLE', name: 'A shape' }] },
    { type: 'COMPONENT', name: 'Icon B', children: [{ type: 'ELLIPSE', name: 'B shape' }] }
  )
  const [set] = await opened.sketch({
    type: 'COMPONENT_SET',
    name: 'Card',
    componentPropertyDefinitions: [
      { id: PROPERTY.state, name: 'State', type: 'VARIANT', defaultValue: 'Default' },
      { id: PROPERTY.label, name: 'Label', type: 'TEXT', defaultValue: 'Default label' },
      { id: PROPERTY.badge, name: 'Show badge', type: 'BOOLEAN', defaultValue: 'true' },
      { id: PROPERTY.icon, name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: icon }
    ],
    children: ['Default', 'Hover'].map((state, column) => ({
      type: 'COMPONENT',
      name: `${state} card`,
      x: column * 260,
      width: 220,
      height: 100,
      componentPropertyValues: { State: state },
      children: [
        {
          type: 'TEXT',
          name: 'Label',
          text: `${state} label`,
          componentPropertyReferences: [{ propertyId: PROPERTY.label, field: 'TEXT' }]
        },
        {
          type: 'FRAME',
          name: 'Badge',
          componentPropertyReferences: [{ propertyId: PROPERTY.badge, field: 'VISIBLE' }]
        }
      ]
    }))
  })
  return opened.ask(
    ({ editor, with: made }) => {
      const variants = editor.graph.getChildren(made.set)
      for (const variant of variants) {
        const icon = editor.graph.createInstance(made.icon, variant.id, { name: 'Icon' })
        if (!icon) throw new Error('The icon has no instance')
        editor.graph.updateNode(icon.id, {
          componentPropertyReferences: [{ propertyId: made.property, field: 'INSTANCE_SWAP' }]
        })
      }
      const place = { x: 200, y: 300 }
      const card = editor.graph.createInstance(variants[0].id, editor.state.currentPageId, place)
      if (!card) throw new Error('The card has no instance')
      editor.select([card.id])
      return card.id
    },
    { set, icon, property: PROPERTY.icon }
  )
}

/** What a card shows: its words, whether its badge is there, and the name of its icon. */
function shows(id = card) {
  return bench().ask(({ editor, with: instance }) => {
    const parts = editor.graph.getChildren(instance)
    const named = (name: string) => parts.find((part) => part.name === name)
    return {
      label: named('Label')?.text,
      badge: named('Badge')?.visible,
      icon: parts.find(({ type }) => type === 'INSTANCE')?.name
    }
  }, id)
}
const label = async (id?: string) => (await shows(id)).label

const panel = () => propertySection(bench().page, 'Component properties')
const words = () => panel().getByRole('textbox', { name: 'Label' })
const badge = () => panel().getByRole('switch', { name: 'Show badge' })
const list = (name: string) => panel().getByRole('combobox', { name })

test('updates text while typing and undoes a burst as one edit', async () => {
  const { canvas } = bench()
  await canvas.waitForRender()
  const drawn = await canvas.screenshotCanvas()
  await words().fill('Live')
  await expect(words()).toBeFocused()
  await expect.poll(() => label()).toBe('Live')
  await expect.poll(async () => drawn.equals(await canvas.screenshotCanvas())).toBe(false)
  await words().blur()

  await words().focus()
  await words().pressSequentially(' typing')
  await expect(words()).toBeFocused()
  await expect.poll(() => label()).toBe('Live typing')
  await words().press('Enter')
  await words().blur()

  // One step for each time the field was typed in, however many keys that took.
  for (const earlier of ['Live', 'Default label']) {
    await canvas.undo()
    await expect.poll(() => label()).toBe(earlier)
    await expect(words()).toHaveValue(earlier)
  }
})

test('renders and applies all component property control types', async () => {
  for (const control of [list('State'), words(), badge(), list('Icon')])
    await expect(control).toBeVisible()

  await bench().type(words(), 'Custom label', 'Tab')
  await badge().click()
  await bench().choose(list('Icon'), 'Icon B')
  const custom = { label: 'Custom label', badge: false, icon: 'Icon B' }
  expect(await shows()).toEqual(custom)

  // Another state of the card keeps the words given to this one.
  await bench().choose(list('State'), 'Hover')
  expect(await label()).toBe(custom.label)
  await expect(panel()).toHaveScreenshot('component-properties-controls.png')
})

test.describe('two cards at once', () => {
  let other = ''
  const both = async <Part>(read: (id: string) => Promise<Part>) => [
    await read(card),
    await read(other)
  ]
  const badges = () => both(async (id) => (await shows(id)).badge)

  test.beforeAll(async () => {
    other = await bench().ask(({ editor, with: first }) => {
      const component = editor.graph.getNode(first)?.componentId
      const place = { x: 500, y: 300 }
      const copy =
        component && editor.graph.createInstance(component, editor.state.currentPageId, place)
      if (!copy) throw new Error('The card has no second instance')
      editor.select([first, copy.id])
      return copy.id
    }, card)
    await bench().canvas.waitForRender()
  })

  test('a switch they differ on is mixed, sets both, and undoes at once', async () => {
    await expect(badge()).toHaveAttribute('data-mixed', 'true')
    await badge().click()
    await expect.poll(badges).toEqual([true, true])
    await bench().canvas.undo()
    expect(await badges()).toEqual([false, true])
  })

  test('typing writes in both, and undoes at once', async () => {
    const apart = await both(label)
    await words().fill('Shared text')
    await expect(words()).toBeFocused()
    await expect.poll(() => both(label)).toEqual(['Shared text', 'Shared text'])
    await words().blur()
    await bench().canvas.undo()
    await expect.poll(() => both(label)).toEqual(apart)
  })

  test('a layer that is no card takes the section away', async () => {
    const [rectangle] = await bench().sketch({ type: 'RECTANGLE' })
    await bench().select(card, rectangle)
    await expect(panel()).toHaveCount(0)
  })
})
