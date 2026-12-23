import type { HTMLRule, HTMLSource } from '@kalka/scene-graph'

/**
 * The rules of a page that no utility says: what draws no element, such as `@keyframes`, and
 * selectors about more than an element and the ones around it. They stay CSS.
 */

const declared = ({ declarations }: Pick<HTMLRule, 'declarations'>) =>
  declarations
    .map(({ name, value, important }) => `${name}:${value}${important ? ' !important' : ''}`)
    .join(';')

/** The at-rules whose blocks the utilities say themselves. */
const SAID_AROUND = /^@(?:media|container|layer)\b/i
/** What someone changes in a page as they use it, which is not only what the code says. */
const TOGGLED = /:(?:checked|disabled|enabled|empty|target|not\([^)]*:)|\[\s*open\b/i

/** Whether a rule is about elements but only when the page is used, or in some browsers. */
export function staysCSS(rule: HTMLRule): boolean {
  const heads = [rule.selector, ...rule.around]
  return heads.some((head) => (head.startsWith('@') ? !SAID_AROUND.test(head) : TOGGLED.test(head)))
}

interface Nested {
  head: string
  said: string
  inside: Nested[]
}

const printed = ({ head, said, inside }: Nested): string => {
  const body = [said, ...inside.map(printed)].filter((part) => part !== '')
  return body.length > 0 ? `${head}{${body.join(said && inside.length > 0 ? ';' : '')}}` : ''
}

/** What each rule leaves to CSS: all of it, the selectors not understood, or nothing. */
function leftHead(rule: HTMLRule, isKept: boolean): string | null {
  if (isKept || rule.unread === undefined) return rule.selector
  return rule.unread.length > 0 ? rule.unread.join(',') : null
}

/** The CSS of `rules` that `kept`, by place, or their selectors, leave out of the utilities. */
export function leftoverCSS(source: HTMLSource, kept: ReadonlySet<number>): string {
  const blocks: Nested[] = []
  for (const [place, rule] of source.rules().entries()) {
    const head = leftHead(rule, kept.has(place))
    const said = declared(rule)
    if (head === null || said === '') continue
    let block: Nested = { head, said, inside: [] }
    for (const around of rule.around.toReversed())
      block = { head: around, said: '', inside: [block] }
    blocks.push(block)
  }
  return [...importsOf(source.text), ...joined(blocks).map(printed)].join('')
}

/** Neighbours in the same at-rule go in one: the steps of `@keyframes` are one animation. */
function joined(blocks: readonly Nested[]): Nested[] {
  const out: Nested[] = []
  for (const block of blocks) {
    const last = out.at(-1)
    if (last && last.head === block.head && last.said === '' && block.said === '')
      last.inside.push(...block.inside)
    else out.push({ ...block, inside: [...block.inside] })
  }
  return out.map((block) => ({ ...block, inside: joined(block.inside) }))
}

const IMPORT = /@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;<]*;/gi

/** Sheets of other sites, which hold fonts more often than not. */
const importsOf = (html: string): string[] =>
  (html.match(/<style[^>]*>[\s\S]*?<\/style>/gi) ?? []).flatMap(
    (sheet) => sheet.match(IMPORT) ?? []
  )

/** Whether a class is one that what stays CSS asks for. */
export const usesClass = (css: string, name: string): boolean => css.includes(`.${name}`)
