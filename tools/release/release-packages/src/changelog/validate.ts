import type { Heading, List, RootContent } from 'mdast'

import { lineOf, sectionsOf, sourceOf, titleOf, type Section } from './sections.ts'

const UNRELEASED = 'Unreleased'
const CATEGORIES = ['Breaking changes', 'Added', 'Changed', 'Fixed', 'Performance', 'Security']
const RELEASE = /^\d+\.\d+\.\d+(?:-[\w.-]+)? — (?<date>\d{4}-\d{2}-\d{2})$/

function isCalendarDay(date: string): boolean {
  const time = Date.parse(`${date}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date)
}

function releaseError({ line, title }: Section): string[] {
  if (title === UNRELEASED) return []
  const date = RELEASE.exec(title)?.groups?.date
  if (!date)
    return [`Line ${line}: invalid release heading "${title}"; expected "## x.y.z — YYYY-MM-DD".`]
  return isCalendarDay(date) ? [] : [`Line ${line}: invalid release date "${date}".`]
}

function isBullets(node: RootContent | undefined): node is List {
  return node?.type === 'list' && !node.ordered
}

/** Whether bullets come before the next heading, right after a category's own. */
function hasBullets(following: RootContent[]): boolean {
  const next = following.findIndex((node) => node.type === 'heading' && node.depth <= 3)
  return following.slice(0, next === -1 ? undefined : next).some(isBullets)
}

/** Reads the pending changes from top to bottom, since most rules depend on what came before. */
class UnreleasedReader {
  readonly errors: string[] = []
  private readonly categories: string[] = []
  private readonly bullets = new Map<string, number>()
  private inCategory = false

  constructor(private readonly source: string) {}

  read(content: RootContent[]): string[] {
    for (const [index, node] of content.entries()) {
      if (node.type === 'heading') this.readHeading(node, content.slice(index + 1))
      else if (isBullets(node)) this.readBullets(node)
      else this.report(node, 'unexpected content in Unreleased.')
    }
    return this.errors
  }

  private report(node: Heading | RootContent, message: string): void {
    this.errors.push(`Line ${lineOf(node)}: ${message}`)
  }

  private readHeading(heading: Heading, following: RootContent[]): void {
    if (heading.depth !== 3) {
      this.report(heading, 'Unreleased content may only use level-three category headings.')
      return
    }
    const name = titleOf(heading, this.source)
    const rank = CATEGORIES.indexOf(name)
    this.inCategory = rank !== -1
    if (!this.inCategory) {
      this.report(
        heading,
        `unsupported Unreleased category "${name}"; use ${CATEGORIES.join(', ')}.`
      )
      return
    }
    if (this.categories.includes(name))
      this.report(heading, `duplicate Unreleased category "${name}".`)
    if (this.categories.some((earlier) => CATEGORIES.indexOf(earlier) > rank))
      this.report(heading, `Unreleased category "${name}" is out of order.`)
    if (!hasBullets(following)) this.report(heading, `Unreleased category "${name}" is empty.`)
    this.categories.push(name)
  }

  private readBullets(list: List): void {
    if (!this.inCategory)
      this.report(list, 'Unreleased bullets must follow an allowed category heading.')
    for (const item of list.children) {
      const text = sourceOf(item, this.source).trim().replaceAll(/\s+/g, ' ')
      const first = this.bullets.get(text)
      if (first === undefined) this.bullets.set(text, lineOf(item))
      else this.report(item, `duplicate Unreleased bullet (first seen on line ${first}).`)
    }
  }
}

/** Everything wrong with the changelog, one message per error. */
export function changelogErrors(source: string): string[] {
  const sections = sectionsOf(source)
  const pending = sections.filter(({ title }) => title === UNRELEASED)
  return [
    ...(pending.length === 1
      ? []
      : [`Expected exactly one "## Unreleased" section; found ${pending.length}.`]),
    ...sections.flatMap(releaseError),
    ...(pending[0] ? new UnreleasedReader(source).read(pending[0].content) : [])
  ]
}
