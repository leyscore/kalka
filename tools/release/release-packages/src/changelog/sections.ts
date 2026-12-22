import type { Heading, Root, RootContent } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'

/** A level-two heading of the changelog and everything up to the next one. */
export interface Section {
  title: string
  line: number
  content: RootContent[]
  /** The Markdown under the heading. */
  source: string
}

export function lineOf(node: Heading | RootContent): number {
  return node.position?.start.line ?? 0
}

export function sourceOf(node: Heading | RootContent, source: string): string {
  return source.slice(node.position?.start.offset, node.position?.end.offset)
}

/** The text of a heading as it is written, without the leading marks. */
export function titleOf(heading: Heading, source: string): string {
  return sourceOf(heading, source).replace(/^#+/, '').trim()
}

export function sectionsOf(source: string): Section[] {
  const { children }: Root = fromMarkdown(source)
  const starts = children.flatMap((node, index) =>
    node.type === 'heading' && node.depth === 2 ? [{ node, index }] : []
  )
  return starts.map(({ index, node }, position) => {
    const next = starts[position + 1]
    return {
      title: titleOf(node, source),
      line: lineOf(node),
      content: children.slice(index + 1, next?.index),
      source: source.slice(node.position?.end.offset, next?.node.position?.start.offset).trim()
    }
  })
}
