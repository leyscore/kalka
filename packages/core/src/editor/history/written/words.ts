import { isEqual, pickBy } from 'es-toolkit'

import { characterStyleToCSS, serializeNode, textRunChildren } from '@kalka/dom-css/export'
import type { HTMLSource, LetterStyle } from '@kalka/engine'
import type { CharacterStyleOverride, SceneNode } from '@kalka/scene-graph'

/** One character of a text, as a reader counts them, with what its style runs say of it. */
interface Letter {
  character: string
  style: CharacterStyleOverride
}

function lettersOf(node: SceneNode): Letter[] {
  let at = 0
  return Array.from(node.text, (character) => {
    const start = at
    at += character.length
    // The runs of a link hold those inside it, which come after and stay on top.
    const runs = node.styleRuns.filter(
      (run) => run.start <= start && start < run.start + run.length
    )
    return { character, style: Object.assign({}, ...runs.map((run) => run.style)) }
  })
}

/** How many of the first letters two texts share, up to `most`. */
function shared(a: readonly Letter[], b: readonly Letter[], most: number): number {
  let count = 0
  while (count < most && a[count]?.character === b[count]?.character) count++
  return count
}

/**
 * The style each letter of `after` has when words are only typed over those of `before`: what
 * stays keeps its own, and what is new takes that of the letter before it.
 */
function typedStyles(before: readonly Letter[], after: readonly Letter[]) {
  const most = Math.min(before.length, after.length)
  const start = shared(before, after, most)
  const end = shared(before.toReversed(), after.toReversed(), most - start)
  const replaces = start === 0 || before.length - end > start
  const over = before.at(replaces ? start : start - 1)
  return after.map((_, at) => {
    if (at < start) return before[at]?.style ?? {}
    if (at >= after.length - end) return before[at - after.length + before.length]?.style ?? {}
    return over?.style ?? {}
  })
}

/** The CSS a text gives its letters where no run says otherwise. */
function ownCSS(node: SceneNode): Record<string, string | undefined> {
  return characterStyleToCSS({
    fontFamily: node.fontFamily,
    fontSize: node.fontSize,
    fontWeight: node.fontWeight,
    italic: node.italic,
    letterSpacing: node.letterSpacing,
    lineHeight: node.lineHeight,
    textDecoration: node.textDecoration,
    fills: node.fills
  })
}

/** What to write on letters that had the style `from` and have the style `to`. */
function letterStyles(
  node: SceneNode,
  from: CharacterStyleOverride,
  to: CharacterStyleOverride
): LetterStyle[] {
  const before: Record<string, string | undefined> = characterStyleToCSS(from)
  const after: Record<string, string | undefined> = characterStyleToCSS(to)
  const own = ownCSS(node)
  const changed = pickBy({ ...before, ...after }, (_, name) => before[name] !== after[name])
  return Object.keys(changed).map((name) => ({
    name,
    value: String(after[name] ?? own[name] ?? 'initial'),
    own: after[name] === undefined
  }))
}

/** Writes the words and the letters' styles as edits of the markup there; false if refused. */
function writeInPlace(
  source: HTMLSource,
  element: number,
  before: SceneNode,
  after: SceneNode
): boolean {
  // Blocks such as lists and paragraphs set apart are markup of their own.
  if (after.listLines.length > 0 || !isEqual(before.listLines, after.listLines)) return false
  const was = lettersOf(before)
  const now = lettersOf(after)
  const typed = typedStyles(was, now)
  if (now.some(({ style }, at) => !isEqual(style.hyperlink, typed[at]?.hyperlink))) return false
  if (source.edit({ op: 'retype', id: element, was: before.text, value: after.text })) return false
  let start = 0
  while (start < now.length) {
    const from = typed[start] ?? {}
    const to = now[start]?.style ?? {}
    let end = start + 1
    while (end < now.length && isEqual(now[end]?.style, to) && isEqual(typed[end] ?? {}, from))
      end++
    const styles = isEqual(from, to) ? [] : letterStyles(after, from, to)
    if (
      styles.length > 0 &&
      source.edit({ op: 'dress', id: element, was: after.text, start, end, styles })
    )
      return false
    start = end
  }
  return true
}

/**
 * Writes what a text layer says, and how its letters look, into its element. The markup its
 * author put among the words stays; only an edit it has no place for, such as a line break or a
 * link, writes the content of the element again.
 */
export function writeWords(
  source: HTMLSource,
  element: number,
  before: SceneNode,
  after: SceneNode
): void {
  const same = (['text', 'styleRuns', 'listLines'] as const).every((field) =>
    isEqual(before[field], after[field])
  )
  if (same || writeInPlace(source, element, before, after)) return
  const links = after.htmlTag !== 'a' && after.htmlTag !== 'button'
  const html = textRunChildren(after, { links })
    .map((child) => serializeNode(child))
    .join('')
    .replaceAll('\n', '<br>')
  source.edit({ op: 'content', id: element, html })
}
