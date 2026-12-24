// Selectors read apart: a rule comes along when it can style the copied element, whatever state it
// is in, and says no more of the page around it than the copy still has.

/** States an element is not in while it is copied: its rules for them come along all the same. */
const STATES =
  'hover|active|focus|focus-visible|focus-within|visited|link|target|autofill|-webkit-autofill|open|popover-open'
const NOT_IN_STATE = new RegExp(`(?<!\\\\):not\\([^()]*(?<!\\\\):(?:${STATES})\\b[^()]*\\)`, 'g')
const STATE_OR_PART = new RegExp(
  `(?<!\\\\)::[\\w-]+(?:\\([^()]*\\))?|(?<!\\\\):(?:before|after|first-line|first-letter|${STATES})(?![\\w(-])`,
  'g'
)

/** Whether a part of a selector stood alone, so that taking it out leaves nothing to match. */
function stoodAlone(selector: string, at: number): boolean {
  return at === 0 || /[\s>+~(,]/.test(selector[at - 1] ?? '')
}

/** The selector of the elements a rule is about, without their states and pseudo-elements. */
export function atRest(selector: string): string {
  return selector
    .replace(NOT_IN_STATE, (_match, at: number) => (stoodAlone(selector, at) ? '*' : ''))
    .replace(STATE_OR_PART, (_match, at: number, whole: string) =>
      stoodAlone(whole, at) ? '*' : ''
    )
}

/** Calls `visit` with each character outside brackets, quotes and escapes. */
function eachOutside(selector: string, visit: (character: string, at: number) => void): void {
  let depth = 0
  let quote = ''
  for (let at = 0; at < selector.length; at++) {
    const character = selector[at] ?? ''
    if (character === '\\') at++
    else if (quote) quote = character === quote ? '' : quote
    else if (character === '"' || character === "'") quote = character
    else if (character === '(' || character === '[') depth++
    else if (character === ')' || character === ']') depth--
    else if (depth === 0) visit(character, at)
  }
}

/** The selectors of a list, such as `h1, h2:is(.a, .b)`. */
export function selectorList(list: string): string[] {
  const commas = [-1]
  eachOutside(list, (character, at) => {
    if (character === ',') commas.push(at)
  })
  return commas.map((comma, index) => list.slice(comma + 1, commas[index + 1]).trim())
}

/** A selector and what is left of it without its first elements: `.a .b > p`, `.b > p`, `p`. */
export function selectorEndings(selector: string): string[] {
  const starts = [0]
  eachOutside(selector, (character, at) => {
    const next = selector[at + 1] ?? ''
    if (/[\s>+~]/.test(character) && next && !/[\s>+~]/.test(next)) starts.push(at + 1)
  })
  return starts.map((start) => selector.slice(start))
}

/** A nested rule's selector, read outside the rule it is in. */
export function outsideNesting(selector: string, parent: string): string {
  const own = `:is(${parent})`
  return selectorList(selector)
    .map((part) => (part.includes('&') ? part.replaceAll('&', own) : `${own} ${part}`))
    .join(', ')
}
