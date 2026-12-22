import type { StateElement } from '#dom-css/behaviours/states/types'
import type { DesignStyleDeclaration } from '#dom-css/types'
import { isEmptyObject } from 'es-toolkit/predicate'

/** Properties that put a layer somewhere or size it, by themselves or with a longhand's ending. */
const PLACES = [
  'position|inset|left|top|right|bottom|z-index|order',
  '(min-|max-)?(width|height)',
  'margin(-.+)?',
  'flex(-(grow|shrink|basis))?|(align|justify)-self|grid-(area|column|row)(-.+)?',
  'transform(-origin)?|rotate|translate|scale'
]
const PLACEMENT = new RegExp(`^(${PLACES.join('|')})$`)

/** Whether a property says where a layer goes, as opposed to what it looks like. */
export const isPlacement = (property: string) => PLACEMENT.test(property)

/** The declarations of a style that pass a test. */
export const declarationsWhere = (
  style: DesignStyleDeclaration,
  test: (property: string, value: string) => boolean
): DesignStyleDeclaration =>
  Object.fromEntries(Object.entries(style).filter(([property, value]) => test(property, value)))

/** Rewrites what is declared on a layer in every state, dropping rules left with nothing. */
export function restyle(
  element: StateElement,
  change: (style: DesignStyleDeclaration) => DesignStyleDeclaration
): void {
  element.base = change(element.base)
  element.rules = element.rules.flatMap((rule) => {
    const style = change(rule.style)
    return isEmptyObject(style) ? [] : [{ ...rule, style }]
  })
}

/**
 * Leaves a layer that a component of its own draws only what its parent decides: where it goes,
 * and in which states it is there at all.
 */
export function placementOnly(element: StateElement): void {
  const togglesDisplay = (value: string) => value === 'none' || value === 'revert'
  restyle(element, (style) =>
    declarationsWhere(
      style,
      (property, value) =>
        isPlacement(property) || (property === 'display' && togglesDisplay(value))
    )
  )
}
