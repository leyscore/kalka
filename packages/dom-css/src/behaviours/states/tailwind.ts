import { splitWhitespace } from '#dom-css/export/html'
import type { DesignDocument, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { twirl } from 'twirlwind'

import { cssName, propAttribute } from './names'
import type { StateCondition, StateElement, StateNode, StateRule, StateStyles } from './types'

export interface StateTailwindOptions {
  /** The custom properties of `@theme`: a `var()` of one can be written as its utility. */
  themeVariables?: readonly string[]
}

/** Text in an arbitrary variant, where a space has to be `_`. Anything but one word is quoted. */
function bracketed(text: string): string {
  if (/^[\w-]+$/.test(text)) return text
  return `"${text.replaceAll(/\s/g, '_').replaceAll('"', '\\"')}"`
}

/** The Tailwind variants of a condition, each to be tested on the element or on its group. */
function conditionVariants(condition: StateCondition): string[] {
  switch (condition.type) {
    case 'state':
      return [`data-[state=${bracketed(condition.value)}]`]
    case 'prop': {
      const attribute = propAttribute(condition.name).replace(/^data-/, '')
      return [`data-[${attribute}=${bracketed(condition.value)}]`]
    }
    case 'disabled':
      return ['data-disabled']
    case 'filled':
      return ['has-[:is(input,textarea):not(:placeholder-shown)]']
    default: {
      if (condition.state === 'focus') return [condition.within ? 'focus-within' : 'focus-visible']
      // As in the stylesheet, a disabled control does not react to the pointer.
      return ['not-data-disabled', condition.state === 'pressed' ? 'active' : 'hover']
    }
  }
}

function pseudoVariant(pseudo: StateRule['pseudo']): string {
  if (!pseudo) return ''
  return pseudo === 'placeholder' ? 'placeholder:' : `[&::${pseudo}]:`
}

/**
 * Writes the utilities of a component's elements. A condition is mostly tested on another element
 * than the one it styles, so the root is a named group, as is every other layer a rule tests; the
 * names keep a control placed inside another from reacting to the outer one.
 */
class UtilityWriter {
  readonly #root: StateElement
  readonly #groups: Map<StateElement, string>
  readonly #theme: { variables: readonly string[] }

  constructor({ name, root }: StateStyles, { themeVariables = [] }: StateTailwindOptions) {
    this.#root = root
    this.#theme = { variables: themeVariables }
    this.#groups = new Map([[root, cssName(name, 'component')]])
    this.#nameTested(root)
  }

  node(node: StateNode): DesignNode {
    if (node.type === 'text') return node
    const group = this.#groups.get(node)
    const classes = [
      ...(node.attrs.class ? splitWhitespace(node.attrs.class) : []),
      ...(group ? [`group/${group}`] : []),
      ...this.#utilities(node.base),
      ...node.rules.flatMap((rule) => this.#rule(node, rule))
    ]
    return {
      type: 'element',
      tagName: node.tagName,
      attrs: { ...node.attrs, class: classes.join(' ') },
      children: node.children.map((child) => this.node(child))
    }
  }

  #nameTested(element: StateElement): void {
    for (const { on } of element.rules) {
      if (!on || this.#groups.has(on)) continue
      this.#groups.set(on, `${this.#groups.get(this.#root) ?? ''}-${this.#groups.size}`)
    }
    for (const child of element.children) if (child.type === 'element') this.#nameTested(child)
  }

  #rule(element: StateElement, { conditions, on = this.#root, pseudo, style }: StateRule) {
    const variants = conditions.flatMap(conditionVariants)
    const group = on === element ? undefined : this.#groups.get(on)
    const prefix =
      variants.map((it) => (group ? `group-${it}/${group}:` : `${it}:`)).join('') +
      pseudoVariant(pseudo)
    return this.#utilities(style).map((utility) => prefix + utility)
  }

  #utilities(style: DesignStyleDeclaration): string[] {
    const declarations = Object.keys(style).map((property) => `${property}: ${style[property]}`)
    if (declarations.length === 0) return []
    return splitWhitespace(twirl(declarations.join('; '), { theme: this.#theme }))
  }
}

/**
 * Writes the state styles as Tailwind classes: utilities for rest, then what every other variant
 * changes, behind the variants of its conditions. Tailwind makes a longer stack of those more
 * specific, so a combination beats what it combines here as well.
 */
export function stateStylesToTailwind(
  styles: StateStyles,
  options: StateTailwindOptions = {}
): DesignDocument {
  const writer = new UtilityWriter(styles, options)
  return { type: 'document', children: [writer.node(styles.root)] }
}
