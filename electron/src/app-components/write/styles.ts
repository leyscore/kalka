import type { Edit } from './edits'

export interface Declaration {
  name: string
  value: string
}

interface Block {
  /** The selectors that lead to it, a nested one joined to the one around it. */
  selectors: string[]
  /** Between its braces. */
  start: number
  end: number
  /** Whether a condition such as `@media` is around it. */
  isConditional: boolean
}

/** A sheet with its comments and strings blanked, so that no brace in them counts. */
const blanked = (css: string) =>
  css.replace(
    /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|(?<![:\w])\/\/[^\n]*/g,
    (text) => text.replace(/[^\n]/g, ' ')
  )

/** Selectors as they stand in a rule of others. */
function nested(own: string[], above: string[]): string[] {
  if (above.length === 0) return own
  return above.flatMap((outer) =>
    own.map((one) => (one.includes('&') ? one.replaceAll('&', outer) : `${outer} ${one}`))
  )
}

/** The rules of a sheet with their places: plain CSS, nested CSS, SCSS and Less alike. */
export function blocksOf(css: string): Block[] {
  const plain = blanked(css)
  const blocks: Block[] = []
  const open: { block: Block | null; isConditional: boolean; selectors: string[] }[] = []
  let from = 0
  for (const { 0: mark, index } of plain.matchAll(/[{};]/g)) {
    if (mark === '{') {
      const head = css.slice(from, index).trim()
      const outer = open.at(-1)
      const isAt = plain.slice(from, index).trim().startsWith('@')
      const own = head.split(',').map((one) => one.trim().replace(/\s+/g, ' '))
      const above = outer?.selectors ?? []
      const selectors = isAt ? above : nested(own, above)
      const isConditional = (outer?.isConditional ?? false) || (isAt && !/^@layer\b/.test(head))
      const block = isAt ? null : { selectors, start: index + 1, end: index + 1, isConditional }
      if (block) blocks.push(block)
      open.push({ block, isConditional, selectors })
    } else if (mark === '}') {
      const closed = open.pop()
      if (closed?.block) closed.block.end = index
    }
    from = index + 1
  }
  return blocks
}

/** A selector as its author wrote it: without what Vue and CSS modules add to its names. */
export const authored = (selector: string) =>
  selector
    .replace(/\[data-v-[\da-f]+\]/g, '')
    .replace(/\._([\w-]+?)_[\w-]{5}_\d+/g, '.$1')
    .replace(/\s+/g, ' ')
    .trim()

/** The edits that set declarations in the last rule of a sheet with a selector, or null. */
export function ruleEdits(
  css: string,
  selector: string,
  declarations: readonly Declaration[]
): Edit[] | null {
  const wanted = authored(selector)
  const block = blocksOf(css).findLast(
    ({ selectors, isConditional }) => !isConditional && selectors.includes(wanted)
  )
  if (!block) return null
  const inner = css.slice(block.start, block.end)
  // Only what is right in the rule: a nested one has its own declarations.
  const own = blanked(inner).replace(/[^;{}]*\{[^{}]*\}/g, (text) => ' '.repeat(text.length))
  const edits: Edit[] = []
  const added: string[] = []
  for (const { name, value } of declarations) {
    const said = [...own.matchAll(/(^|[;{}])(\s*)([\w-]+)(\s*:\s*)([^;]*)/g)].findLast(
      ([, , , property]) => property === name
    )
    if (said) {
      const start =
        block.start + said.index + said[1].length + said[2].length + said[3].length + said[4].length
      const written = css.slice(start, start + said[5].length)
      const important = /\s*!important\s*$/.exec(written)?.[0].trimEnd() ?? ''
      edits.push({ start, end: start + written.trimEnd().length, text: `${value}${important}` })
    } else added.push(`${name}: ${value}`)
  }
  if (added.length > 0) edits.push(addition(inner, own, block, added))
  return edits
}

/** New declarations after the last one of a rule, laid out as the others are. */
function addition(inner: string, own: string, block: Block, added: readonly string[]): Edit {
  const last = own.trimEnd().length
  const at = block.start + last
  const ends = last === 0 || /[;{}]$/.test(own.trimEnd()) ? '' : ';'
  const isOneLine = !inner.includes('\n')
  const indent = isOneLine ? ' ' : `\n${/\n([ \t]*)\S/.exec(inner)?.[1] ?? '  '}`
  return { start: at, end: at, text: `${ends}${added.map((one) => `${indent}${one};`).join('')}` }
}
