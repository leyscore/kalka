import type { DesignDocument, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import cssesc from 'cssesc'
import { compact, sortBy } from 'es-toolkit/array'

import { layerClassNames, propAttribute } from './names'
import type { StateCondition, StateElement, StateNode, StateRule, StateStyles } from './types'

export interface StateStylesheet {
  /** The markup, styled by class alone. */
  document: DesignDocument
  css: string
}

const attributeTest = (name: string, value: string) =>
  `[${name}=${cssesc(value, { quotes: 'double', wrap: true })}]`

/** Matches a field once something is typed, which is when its placeholder goes. */
export const FILLED = ':has(:is(input, textarea):not(:placeholder-shown))'

/** What a condition adds to the selector of the element it is tested on. */
export function conditionSelector(condition: StateCondition): string {
  switch (condition.type) {
    case 'state':
      return attributeTest('data-state', condition.value)
    case 'prop':
      return attributeTest(propAttribute(condition.name), condition.value)
    case 'disabled':
      return '[data-disabled]'
    case 'filled':
      return FILLED
    default: {
      if (condition.state === 'focus') return condition.within ? ':focus-within' : ':focus-visible'
      // Pointing at a disabled control does nothing, so it must not change how it looks either.
      return `:${condition.state === 'pressed' ? 'active' : 'hover'}:not([data-disabled])`
    }
  }
}

/** The markup with each element's class added, and no style left on it. */
function classedNode(node: StateNode, classes: ReadonlyMap<StateElement, string>): DesignNode {
  if (node.type === 'text') return node
  const names = compact([node.attrs.class, classes.get(node)])
  return {
    type: 'element',
    tagName: node.tagName,
    attrs: { ...node.attrs, class: names.join(' ') },
    children: node.children.map((child) => classedNode(child, classes))
  }
}

/** Selectors of a component's layers, each scoped to its root so that no other markup matches. */
class LayerSelectors {
  readonly #classes: ReadonlyMap<StateElement, string>
  readonly #root: StateElement

  constructor(root: StateElement, classes: ReadonlyMap<StateElement, string>) {
    this.#root = root
    this.#classes = classes
  }

  layer(element: StateElement): string {
    return this.#compose(element, '', undefined)
  }

  rule(element: StateElement, { conditions, on, pseudo }: StateRule): string {
    const tested = conditions.map(conditionSelector).join('')
    return this.#compose(element, tested, on) + (pseudo ? `::${pseudo}` : '')
  }

  /** Root, then the layer tested if it is another one, then the layer styled. */
  #compose(element: StateElement, tested: string, on: StateElement | undefined): string {
    const anchor = on && this.#class(on) ? on : undefined
    const path = anchor
      ? [this.#class(this.#root), `${this.#class(anchor)}${tested}`]
      : [`${this.#class(this.#root)}${tested}`]
    if (element !== this.#root && element !== anchor) path.push(this.#class(element))
    return path.join(' ')
  }

  #class(element: StateElement): string {
    const name = this.#classes.get(element)
    return name ? `.${name}` : ''
  }
}

/**
 * Prints the state styles as a stylesheet with a class per layer. Rules go from few conditions to
 * many; as each condition also adds to the selector, a variant that combines two others beats
 * both. The CSS object model does the writing, and refuses a selector it cannot parse.
 */
export async function stateStylesToCSS(styles: StateStyles): Promise<StateStylesheet> {
  const classes = layerClassNames(styles)
  const selectors = new LayerSelectors(styles.root, classes)
  const rules: { selector: string; depth: number; style: DesignStyleDeclaration }[] = []
  for (const element of classes.keys()) {
    if (Object.keys(element.base).length > 0)
      rules.push({ selector: selectors.layer(element), depth: 0, style: element.base })
    for (const rule of element.rules)
      rules.push({
        selector: selectors.rule(element, rule),
        depth: rule.conditions.length,
        style: rule.style
      })
  }

  // Imported here since pages use this module too, for selectors, and never get this far.
  const cssom = await import('@acemir/cssom')
  const sheet = new cssom.CSSStyleSheet()
  for (const { selector, style } of sortBy(rules, ['depth'])) {
    const at = sheet.insertRule(`${selector} {}`, sheet.cssRules.length)
    const { style: target } = sheet.cssRules[at] as CSSStyleRule
    for (const property of Object.keys(style)) target.setProperty(property, style[property])
  }
  const document: DesignDocument = {
    type: 'document',
    children: [classedNode(styles.root, classes)]
  }
  return { document, css: sheet.toString() }
}
