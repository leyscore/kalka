import { describe, expect, test } from 'bun:test'

import { words } from '#dom-css-tests/drawing'
import { cssRules } from '#dom-css-tests/helpers'
import {
  stateStyles,
  stateStylesToCSS,
  stateStylesToTailwind,
  type StateCondition,
  type StateElement,
  type StateRule,
  type StateStyles
} from '#dom-css/behaviours/states/index'
import { allElements } from '#dom-css/behaviours/states/tree'
import { compileTailwindCSS } from '#dom-css/import/tailwind'
import type { DesignDocument, DesignNode } from '#dom-css/types'
import { sortBy } from 'es-toolkit/array'

import { emptyBehaviour } from '@kalka/scene-graph'

import {
  buttonSet,
  checkboxSet,
  drawVariants,
  emailField,
  switchSet,
  tabs,
  toggleSet,
  type Drawn
} from './library'

function stylesOf({ graph, set }: Drawn): StateStyles {
  const styles = stateStyles(graph, set)
  if (!styles) throw new Error(`${set.name} has no styles for its states`)
  return styles
}

/** The layer found by going down through these keys. */
function layer(from: StateElement, ...keys: string[]): StateElement {
  return keys.reduce((parent, key) => {
    const found = parent.children.find((child) => child.type === 'element' && child.key === key)
    if (found?.type !== 'element') throw new Error(`${parent.key} has no ${key}`)
    return found
  }, from)
}

/** A condition in short, such as `hover`, `checked` or `Size=Large`. */
function inShort(condition: StateCondition): string {
  switch (condition.type) {
    case 'state':
      return condition.value
    case 'interaction':
      return condition.within ? `${condition.state} within` : condition.state
    case 'prop':
      return `${condition.name}=${condition.value}`
    default:
      return condition.type
  }
}

const when = ({ conditions }: StateRule) => conditions.map(inShort).join(' + ')

/** What each state changes about a layer, in the order that the rules are written. */
const changes = ({ rules }: StateElement) => rules.map((rule) => [when(rule), rule.style])

describe('the variants of a control', () => {
  test('are the one at rest, and what each other one changes about it', () => {
    const { root } = stylesOf(switchSet())
    expect(root.base).toEqual({
      position: 'relative',
      width: '40px',
      height: '22px',
      'background-color': '#CCD6E0'
    })
    expect(changes(root)).toEqual([
      ['hover', { 'background-color': '#B8C4D6' }],
      ['disabled', { opacity: '0.5' }],
      ['checked', { 'background-color': '#4F45E6' }],
      // It is the same as checked, but says so, since hover alone would make it grey.
      ['checked + hover', { 'background-color': '#4F45E6' }]
    ])
    expect(changes(layer(root, 'Thumb'))).toEqual([['checked', { left: '20px' }]])
  })

  test('hide at rest the layer that only one of them has', () => {
    const indicator = layer(stylesOf(checkboxSet()).root, 'Indicator')
    expect(indicator.base.display).toBe('none')
    expect(changes(indicator)).toEqual([['checked', { display: 'revert' }]])
  })

  test('have a layer for each words that they show, as CSS changes no words', () => {
    const { root } = stylesOf(toggleSet())
    expect(changes(layer(root, 'Label\0Off'))).toEqual([['on', { display: 'none' }]])
    expect(layer(root, 'Label\0On').base.display).toBe('none')
  })

  test('go by each property alone where the designer did not draw both together', () => {
    expect(changes(stylesOf(buttonSet()).root)).toEqual([
      ['hover', { 'background-color': '#B8C4D6' }],
      ['Size=Large', { width: '160px' }]
    ])
  })

  test('each show their own words, even one that meets the conditions of another', () => {
    const says = (size: string, state: string) => {
      if (state === 'Done') return 'Value'
      return size === 'Large' ? 'Placeholder' : 'Plain'
    }
    const { root } = stylesOf(
      drawVariants('Field', {
        axes: { Size: ['Small', 'Large'], State: ['Rest', 'Done'] },
        behaviour: emptyBehaviour('button'),
        look: ({ Size, State }) => [{}, words('Words', says(Size, State))]
      })
    )
    // The words left once the cascade has gone through the rules, the longest conditions last.
    const shown = (...met: string[]) =>
      allElements(root).flatMap(({ base, rules, children }) => {
        const [text] = children.filter((child) => child.type === 'text')
        const applied = rules.filter(({ conditions }) =>
          conditions.every((condition) => met.includes(inShort(condition)))
        )
        const style = Object.assign(
          { ...base },
          ...sortBy(applied, [({ conditions }) => conditions.length]).map((rule) => rule.style)
        )
        return text && style.display !== 'none' ? [text.text] : []
      })
    expect(shown()).toEqual(['Plain'])
    expect(shown('Size=Large')).toEqual(['Placeholder'])
    expect(shown('State=Done')).toEqual(['Value'])
    expect(shown('Size=Large', 'State=Done')).toEqual(['Value'])
  })
})

describe('the variant at rest', () => {
  test('is the one in the top left corner when no property says what it is by default', () => {
    const { graph, set } = buttonSet()
    const { componentPropertyDefinitions } = set
    graph.updateNode(set.id, {
      componentPropertyDefinitions: componentPropertyDefinitions.map((definition) => ({
        ...definition,
        defaultValue: ''
      }))
    })
    const variants = graph.getChildren(set.id)
    for (const [index, { id, name }] of variants.entries())
      graph.updateNode(id, {
        x: 0,
        y: name === 'Size=Small, Interaction=Default' ? 0 : 100 + index * 50
      })
    const rest = variants.find(({ name }) => name === 'Size=Small, Interaction=Default')
    expect(stateStyles(graph, graph.getNode(set.id) ?? set)?.restId).toBe(rest?.id)
  })

  test('has to be drawn: a switch drawn only on would look on at rest', () => {
    const { graph, set } = drawVariants('Switch', {
      axes: { State: ['Off', 'On'] },
      behaviour: {
        ...emptyBehaviour('switch'),
        booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
      },
      look: ({ State }) => (State === 'Off' ? null : [{}])
    })
    expect(stateStyles(graph, set)).toBeNull()
  })
})

/** The classes of every element, outermost first. */
function classesIn({ children }: DesignDocument): string[][] {
  const classes = (node: DesignNode): string[][] =>
    node.type === 'element' ? [node.attrs.class.split(' '), ...node.children.flatMap(classes)] : []
  return children.flatMap(classes)
}

const ACTIVE = { trigger: { opacity: '0.5' }, label: { color: '#fff' } }

/**
 * Tabs of which the first trigger, and its label, look otherwise while it is active. That state is
 * on the trigger, where Reka and Radix put it, and not on the root.
 */
function tabsWithActive(): StateStyles {
  const styles = stylesOf(tabs())
  const trigger = layer(styles.root, 'List', 'List/Trigger#0')
  const label = trigger.children.find((child) => child.type === 'element')
  if (!label) throw new Error('The trigger has no label')
  const conditions: StateCondition[] = [{ type: 'state', value: 'active' }]
  trigger.rules.push({ conditions, on: trigger, style: ACTIVE.trigger })
  label.rules.push({ conditions, on: trigger, style: ACTIVE.label })
  return styles
}

describe('as a stylesheet', () => {
  test('classes are named after the layers, and states are attributes of the root', async () => {
    const { document, css } = await stateStylesToCSS(stylesOf(switchSet()))
    expect(classesIn(document)).toEqual([['switch'], ['switch__thumb']])
    const checked = '.switch[data-state="checked"]'
    const hovered = ':hover:not([data-disabled])'
    expect(Object.fromEntries(cssRules(css))).toMatchObject({
      [`.switch${hovered}`]: { 'background-color': '#B8C4D6' },
      '.switch[data-disabled]': { opacity: '0.5' },
      [`${checked}${hovered}`]: { 'background-color': '#4F45E6' },
      [`${checked} .switch__thumb`]: { left: '20px' }
    })
    // What needs more to be true comes later, so it wins whichever layer is written first.
    const order = [...cssRules(css).keys()]
    expect(order).toContain(checked)
    expect(order.indexOf(checked)).toBeLessThan(order.indexOf(`${checked}${hovered}`))
  })

  test('a field looks filled while its input has words, which the placeholder says', async () => {
    const { css } = await stateStylesToCSS(stylesOf(emailField()))
    const filled = '.email:has(:is(input, textarea):not(:placeholder-shown))'
    expect([...cssRules(css).keys()].some((selector) => selector.startsWith(filled))).toBe(true)
  })

  test('another property is a data attribute, which the component sets', async () => {
    const { css } = await stateStylesToCSS(stylesOf(buttonSet()))
    expect(cssRules(css).get('.button[data-size="Large"]')).toEqual({ width: '160px' })
  })

  test('a state of an inner layer is looked for on it, by the layers inside it too', async () => {
    const { css } = await stateStylesToCSS(tabsWithActive())
    const active = '.settings .settings__trigger[data-state="active"]'
    expect(cssRules(css).get(active)).toEqual(ACTIVE.trigger)
    expect(cssRules(css).get(`${active} .settings__label`)).toEqual(ACTIVE.label)
  })
})

describe('as Tailwind classes', () => {
  /**
   * The selectors that Tailwind compiles these classes to for one property. A CSS parser stumbles on
   * its escaped names, so this takes the innermost blocks, which are in media queries as well.
   */
  async function selectorsFor(property: string, classes: string[]): Promise<string[]> {
    const css = await compileTailwindCSS(classes)
    return Array.from(css.matchAll(/([^{}]+)\{\s*([^{}]*)\}/g))
      .filter(([, , body]) => body.startsWith(`${property}:`))
      .map(([, selector]) => selector.trim())
  }

  test('each state is a variant that compiles to the condition of the stylesheet', async () => {
    const [root, thumb] = classesIn(stateStylesToTailwind(stylesOf(switchSet())))
    expect(root).toContain('group/switch')
    expect(thumb).toContain('group-data-[state=checked]/switch:left-5')

    const all = [...root, ...thumb]
    const ending = async (property: string, end: string) =>
      (await selectorsFor(property, all)).filter((selector) => selector.endsWith(end))
    // The thumb finds the root of its own switch by the name of the group.
    expect(
      await ending('left', ':is(:where(.group\\/switch)[data-state="checked"] *)')
    ).toHaveLength(1)
    // Both conditions at once, which wins over either, and not while disabled.
    expect(
      await ending('background-color', '[data-state="checked"]:not([data-disabled]):hover')
    ).toHaveLength(1)
  })

  test('a field looks filled on the same condition', async () => {
    const classes = classesIn(stateStylesToTailwind(stylesOf(emailField()))).flat()
    const variant = 'has-[:is(input,textarea):not(:placeholder-shown)]'
    const filled = classes.filter((name) => name.includes(variant))
    expect(filled).not.toEqual([])
    expect(await compileTailwindCSS(filled)).toContain(
      ':has(:is(:is(input, textarea):not(:placeholder-shown)))'
    )
  })

  test('an inner layer with a state is a group of its own', async () => {
    const [, , trigger, label] = classesIn(stateStylesToTailwind(tabsWithActive()))
    expect(trigger).toEqual(
      expect.arrayContaining(['group/settings-1', 'data-[state=active]:opacity-50'])
    )
    expect(label).toContain('group-data-[state=active]/settings-1:text-[#fff]')
    const colored = await selectorsFor('color', [...trigger, ...label])
    expect(colored.map((selector) => selector.slice(selector.indexOf(':is(')))).toContain(
      ':is(:where(.group\\/settings-1)[data-state="active"] *)'
    )
  })
})
