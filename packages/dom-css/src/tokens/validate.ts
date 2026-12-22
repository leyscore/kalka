import type { CSSStyleSheetLike } from '@acemir/cssom'
import valueParser from 'postcss-value-parser'

/** The part of a CSS rule object the checks look at, in the browser's model and the headless one. */
interface RuleShape {
  selectorText?: string
  cssRules?: unknown[]
  style?: { length: number; getPropertyValue(property: string): string }
}

const WRAPPING_AT_RULE = /^@(?:media|supports|container)[ (]/

const isRule = (rule: unknown): rule is RuleShape => typeof rule === 'object' && rule !== null

/** A style rule holding one declaration and nothing nested. */
const holdsOneDeclaration = (rule: RuleShape) => rule.style?.length === 1 && !rule.cssRules?.length

/** Says whether strings taken from a document can be written into a stylesheet as they are. */
export interface TokenValidator {
  /** Whether `--name: value` stays a single declaration that reads back as written. */
  declaration(name: string, value: string): boolean
  /**
   * Whether `name`, given without its dashes, can name a custom property. It opens with a letter,
   * a digit or an underscore: a dash there would make a third one after the `--`.
   */
  name(name: string): boolean
  /** Whether a selector or a conditional at-rule wraps one rule, no more and no less. */
  condition(condition: string): boolean
}

/**
 * Token names, values and conditions come from documents anyone can send, so they are tried in a
 * throwaway sheet first. One that closes its rule and opens another leaves more than the single
 * rule expected, and is turned down.
 */
export function createTokenValidator(
  parse: (cssText: string) => CSSStyleSheetLike
): TokenValidator {
  const onlyRule = (cssText: string): RuleShape | undefined => {
    const rules: unknown[] = parse(cssText).cssRules.filter(isRule)
    const [rule] = rules
    return rules.length === 1 && isRule(rule) ? rule : undefined
  }

  const validator: TokenValidator = {
    declaration(name, value) {
      const rule = onlyRule(`:root{--${name}:${value}}`)
      if (!rule || !holdsOneDeclaration(rule)) return false
      return rule.style?.getPropertyValue(`--${name}`).trim() === value.trim()
    },

    name(name) {
      if (!/^\w/.test(name)) return false
      const { nodes } = valueParser(`--${name}`)
      const oneWord = nodes.length === 1 && nodes[0].type === 'word'
      return oneWord && validator.declaration(name, '0')
    },

    condition(condition) {
      const prelude = condition.trim()
      if (prelude.startsWith('@'))
        return (
          WRAPPING_AT_RULE.test(prelude) &&
          onlyRule(`${prelude}{:root{--t:0}}`)?.cssRules?.length === 1
        )
      const rule = onlyRule(`${prelude}{--t:0}`)
      return typeof rule?.selectorText === 'string' && holdsOneDeclaration(rule)
    }
  }
  return validator
}

/** Has the browser itself parse, in a sheet that is never attached to a page. */
export function parseWithBrowser(cssText: string): CSSStyleSheetLike {
  const scratch = new CSSStyleSheet()
  scratch.replaceSync(cssText)
  return { cssRules: Array.from(scratch.cssRules) }
}
