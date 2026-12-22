import type { SceneGraph } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

import { at, color, drawControl, layerNamed } from '#tests/helpers/editor/controls'
import { expect, FRAMEWORKS, test } from '#tests/helpers/editor/exported-app'

const GREY = [204, 214, 224]
const INDIGO = [77, 69, 230]
const WHITE = [255, 255, 255]
const css = (channels: number[]) => colorToCSS(color(channels)[0].color)

const drawSwitch = () =>
  drawControl({
    name: 'Switch',
    behaviour: {
      kind: 'switch',
      booleans: { value: { propertyId: 'variant', on: 'On', off: 'Off' } },
      parts: { thumb: 'thumb' }
    },
    variants: { by: 'State', values: ['Off', 'On'] },
    look: (state) => ({
      ...at(0, 0, 40, 22),
      fills: color(state === 'On' ? INDIGO : GREY),
      holds: {
        Thumb: {
          part: 'thumb',
          ...at(state === 'On' ? 20 : 2, 2, 18, 18),
          fills: color(WHITE)
        }
      }
    })
  })

/** A section that opens under its heading, in a document that may hold other components. */
const drawSection = (name: string, document?: SceneGraph) =>
  drawControl(
    {
      name,
      behaviour: {
        kind: 'collapsible',
        booleans: { open: { propertyId: 'variant', on: 'Yes', off: 'No' } },
        parts: { trigger: 'trigger', content: 'content' }
      },
      variants: { by: 'Open', values: ['No', 'Yes'] },
      look: (open) => ({
        ...at(0, 0, 120, 60),
        holds: {
          Trigger: { part: 'trigger', ...at(0, 0, 120, 20) },
          ...(open === 'Yes' && {
            Content: { part: 'content', ...at(0, 24, 120, 30), fills: color(INDIGO) }
          })
        }
      })
    },
    document
  )

/** A choice between two plans, each a radio of the same set, the first one chosen. */
function drawPlans() {
  const document = drawControl({
    name: 'Radio',
    behaviour: {
      kind: 'radio',
      booleans: { value: { propertyId: 'variant', on: 'On', off: 'Off' } }
    },
    variants: { by: 'Checked', values: ['Off', 'On'] },
    texts: { label: 'Option' },
    look: (checked) => ({
      ...at(0, 0, 100, 20),
      fills: color(checked === 'On' ? INDIGO : GREY),
      holds: { Label: { part: 'label', words: 'Option' } }
    })
  })
  drawControl(
    {
      name: 'Plan',
      behaviour: { kind: 'radioGroup', parts: { items: 'items' } },
      look: () => ({ holds: { Items: { part: 'items', ...at(0, 0, 100, 50) } } })
    },
    document
  )
  const choices = [
    { label: 'Basic', drawn: 'Checked=On' },
    { label: 'Pro', drawn: 'Checked=Off' }
  ]
  for (const [row, { label, drawn }] of choices.entries()) {
    const radio = document.createInstance(
      layerNamed(document, drawn).id,
      layerNamed(document, 'Items').id,
      { name: 'Item', y: row * 25 }
    )
    if (!radio) throw new Error(`The radio ${label} was not placed`)
    // The label of an instance is kept twice: as its property, and as the words the editor shows.
    document.updateNode(radio.id, {
      componentPropertyAssignments: { ...radio.componentPropertyAssignments, label }
    })
    const [words] = document.getChildren(radio.id)
    document.updateNode(words.id, { text: label })
  }
  return document
}

for (const framework of FRAMEWORKS) {
  test.describe(`components exported to ${framework}`, () => {
    test.use({ framework })

    test('a switch looks and moves as drawn, unless it is disabled', async ({ app }) => {
      await app.open(drawSwitch(), 'Switch')
      const control = app.control.getByRole('switch')
      const thumb = app.part('switch', 'thumb')
      await expect(control).not.toBeChecked()
      await expect(control).toHaveCSS('background-color', css(GREY))
      await expect(thumb).toHaveCSS('left', '2px')
      // The class of whoever uses it comes with its own, and leaves its look alone.
      await expect(control).toContainClass('custom')
      await expect(control).toHaveCSS('width', '40px')

      await control.click()
      await expect(control).toBeChecked()
      await expect(control).toHaveCSS('background-color', css(INDIGO))
      await expect(thumb).toHaveCSS('left', '20px')

      const disabled = app.disabled.getByRole('switch')
      await disabled.click({ force: true })
      await expect(disabled).not.toBeChecked()
    })

    test('the default story of a switch plays by turning it on', async ({ app }) => {
      await app.open(drawSwitch(), 'Switch')
      await expect(app.story).toHaveAttribute('data-played', 'to the end')
      await expect(app.story.getByRole('switch')).toBeChecked()
    })

    test('a switch inside a section works there and keeps its look', async ({ app }) => {
      const document = drawSection('Section', drawSwitch())
      const [on, content] = ['State=On', 'Content'].map((name) => layerNamed(document, name))
      document.createInstance(on.id, content.id, { name: 'Notify me' })
      await app.open(document, 'Section')

      const inside = app.control.getByRole('switch')
      await expect(inside).toHaveCount(0)
      await app.control.getByRole('button').first().click()
      await expect(inside).toBeChecked()

      await inside.click()
      await expect(inside).not.toBeChecked()
      await expect(inside).toHaveCSS('background-color', css(GREY))
      await expect(app.part('switch', 'thumb')).toHaveCSS('left', '2px')
    })

    test('one radio of a group is chosen at a time, first the one drawn so', async ({ app }) => {
      await app.open(drawPlans(), 'Plan')
      const plan = (name: string) => app.control.getByRole('radio', { name })
      await expect(plan('Basic')).toBeChecked()
      await expect(plan('Pro')).not.toBeChecked()

      await plan('Pro').click()
      await expect(plan('Pro')).toBeChecked()
      await expect(plan('Basic')).not.toBeChecked()
    })

    test('a tab shows its panel in place of the one before', async ({ app }) => {
      const topics = ['Account', 'Password']
      const document = drawControl({
        name: 'Settings',
        behaviour: { kind: 'tabs', parts: { list: 'list', panels: 'panels' } },
        look: () => ({
          holds: {
            List: { part: 'list', ...at(0, 0, 160, 20) },
            Panels: { part: 'panels', ...at(0, 24, 160, 40) }
          }
        })
      })
      const row = layerNamed(document, 'List')
      const stack = layerNamed(document, 'Panels')
      for (const topic of topics) {
        const trigger = document.createNode('FRAME', row.id, { ...at(0, 0, 70, 20), name: 'Tab' })
        document.createNode('TEXT', trigger.id, { name: 'Label', text: topic })
        const panel = document.createNode('FRAME', stack.id, {
          ...at(0, 0, 160, 40),
          name: 'Panel'
        })
        document.createNode('TEXT', panel.id, { name: 'Words', text: `${topic} settings` })
      }
      await app.open(document, 'Settings')

      const [account, password] = topics.map((topic) => app.control.getByText(`${topic} settings`))
      await expect(account).toBeVisible()
      await app.control.getByRole('tab', { name: 'Password' }).click()
      await expect(password).toBeVisible()
      await expect(account).toBeHidden()
    })

    test('the arrow keys move a slider by its step, up to its end', async ({ app, page }) => {
      const drawn = drawControl({
        name: 'Volume',
        behaviour: {
          kind: 'slider',
          parts: { track: 'track', range: 'range', thumb: 'thumb' },
          numbers: { value: { min: 0, max: 100, step: 5, default: 60 } }
        },
        look: () => ({
          ...at(0, 0, 200, 20),
          holds: {
            Track: {
              part: 'track',
              ...at(0, 8, 200, 4),
              fills: color(GREY),
              holds: { Range: { part: 'range', ...at(0, 0, 120, 4), fills: color(INDIGO) } }
            },
            Thumb: { part: 'thumb', ...at(110, 0, 20, 20), fills: color(WHITE) }
          }
        })
      })
      await app.open(drawn, 'Volume')
      // Reka and Radix make it of inline elements, which would not keep the width drawn.
      await expect(app.root).toHaveCSS('width', '200px')

      const thumb = app.control.getByRole('slider')
      await expect(thumb).toHaveAttribute('aria-valuenow', '60')
      await thumb.focus()
      for (const [key, value] of [
        ['ArrowRight', '65'],
        ['End', '100'],
        ['ArrowRight', '100']
      ]) {
        await page.keyboard.press(key)
        await expect(thumb).toHaveAttribute('aria-valuenow', value)
      }
    })

    test('a number stays in its range, stepped or typed', async ({ app }) => {
      const stepper = (part: string) => ({ part, ...at(0, 0, 24, 24), fills: color(GREY) })
      const drawn = drawControl({
        name: 'Quantity',
        behaviour: {
          kind: 'numberField',
          texts: { text: { propertyId: 'count' } },
          parts: { decrement: 'less', increment: 'more' },
          numbers: { value: { min: 1, max: 10, step: 1, default: 9 } }
        },
        texts: { count: '9' },
        look: () => ({
          layoutMode: 'HORIZONTAL',
          primaryAxisSizing: 'HUG',
          counterAxisSizing: 'HUG',
          itemSpacing: 8,
          holds: {
            Less: stepper('less'),
            Count: {
              part: 'count',
              words: '9',
              ...at(0, 0, 16, 20),
              textAutoResize: 'WIDTH_AND_HEIGHT'
            },
            More: stepper('more')
          }
        })
      })
      await app.open(drawn, 'Quantity')

      const count = app.control.getByRole('spinbutton')
      await expect(count).toHaveValue('9')
      await app.control.getByRole('button', { name: 'Increase' }).click()
      await expect(count).toHaveValue('10')
      await count.fill('42')
      await count.blur()
      await expect(count).toHaveValue('10')
    })

    test('a text field looks filled only while it holds words', async ({ app }) => {
      const drawn = drawControl({
        name: 'Email',
        behaviour: {
          kind: 'textField',
          texts: { value: { propertyId: 'address' } },
          booleans: { filled: { propertyId: 'variant', on: 'Yes', off: 'No' } }
        },
        variants: { by: 'Filled', values: ['No', 'Yes'] },
        texts: { address: 'Email' },
        look: (filled) => ({
          ...at(0, 0, 200, 32),
          fills: color(filled === 'Yes' ? GREY : WHITE),
          holds: {
            Value: { part: 'address', words: filled === 'Yes' ? 'ada@example.com' : 'Email' }
          }
        })
      })
      await app.open(drawn, 'Email')

      const field = app.control.getByRole('textbox')
      await expect(field).toHaveAttribute('placeholder', 'Email')
      await expect(app.root).toHaveCSS('background-color', css(WHITE))
      await field.fill('grace@example.com')
      await expect(app.root).toHaveCSS('background-color', css(GREY))
      await field.clear()
      await expect(app.root).toHaveCSS('background-color', css(WHITE))
    })

    test('a section shows its content, where it was drawn, once opened', async ({ app }) => {
      await app.open(drawSection('Disclosure'), 'Disclosure')
      const content = app.part('disclosure', 'content')
      await expect(content).toBeHidden()

      await app.control.getByRole('button').click()
      await expect(content).toBeVisible()
      await expect(content).toHaveCSS('top', '24px')
      await expect(app.root).toHaveAttribute('data-state', 'open')
    })
  })
}
