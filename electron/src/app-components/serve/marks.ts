import type { TemplateChildNode } from '@vue/compiler-core'
import { MagicString, parse as parseSFC } from 'vue/compiler-sfc'

import type { ElementPlace } from '../protocol'
import { inside, nameOf, parseModule, visit } from '../syntax'

/**
 * How the name of a mark starts. Each element of the code gets an attribute of its own name, so
 * that the ones a component passes down pile up on the element drawn, the innermost first, where
 * one name would say only the last.
 */
export const MARK = 'data-kalka-at-'

/** What takes no attribute, or warns about one it does not know. */
const UNMARKED =
  /^(?:(?:React\.)?(?:Fragment|Suspense|StrictMode|Profiler)|.*Provider|.*\.Consumer)$/

/** The elements of a project's code by the number their mark carries. */
export class Marks {
  private readonly places: ElementPlace[] = []
  private readonly byFile = new Map<string, { code: string; marks: Map<number, number> }>()

  /** The code of a file with a mark on each element, or null when nothing in it draws. */
  mark(file: string, code: string): { code: string; map: object } | null {
    const starts = file.endsWith('.vue') ? templateTags(code, file) : jsxTags(code, file)
    if (starts.length === 0) return null
    const known = this.byFile.get(file)
    // The same code keeps its marks, which elements already drawn carry.
    const marks = known?.code === code ? known.marks : new Map<number, number>()
    this.byFile.set(file, { code, marks })
    const marked = new MagicString(code)
    for (const { start, after } of starts) {
      let mark = marks.get(start)
      if (mark === undefined) {
        mark = this.places.push({ file, start }) - 1
        marks.set(start, mark)
      }
      marked.appendLeft(after, ` ${MARK}${mark}=""`)
    }
    return {
      code: marked.toString(),
      map: marked.generateMap({ hires: true, source: file, includeContent: true })
    }
  }

  /** Where the element of a mark is, and the code of its file as it was when it was marked. */
  place(mark: number): (ElementPlace & { code: string }) | null {
    const place = this.places.at(mark)
    const file = place && this.byFile.get(place.file)
    // A mark of code that has since changed names no place in the new one.
    return place && file?.marks.get(place.start) === mark ? { ...place, code: file.code } : null
  }
}

/** What Vue's compiler calls an element; its list of kinds is not in what `vue` exports. */
const ELEMENT = 1

interface Tag {
  start: number
  /** Where an attribute can be written: after the name of the tag. */
  after: number
}

function jsxTags(code: string, file: string): Tag[] {
  const tags: Tag[] = []
  visit(parseModule(code, file), (node) => {
    if (node.type !== 'JSXOpeningElement') return
    const name = inside(node, 'name')
    if (!name || UNMARKED.test(nameOf(name) ?? '')) return
    const given = inside(node, 'typeParameters') ?? inside(node, 'typeArguments')
    tags.push({ start: node.start, after: (given ?? name).end })
  })
  return tags
}

function templateTags(code: string, file: string): Tag[] {
  const { template } = parseSFC(code, { filename: file, sourceMap: false }).descriptor
  if (!template?.ast || template.lang) return []
  const tags: Tag[] = []
  const walkAll = (nodes: readonly TemplateChildNode[]) => {
    for (const node of nodes) {
      if (node.type !== ELEMENT) continue
      const { offset } = node.loc.start
      if (!/^(?:template|slot|Transition(?:Group)?|KeepAlive|Suspense|Teleport)$/i.test(node.tag))
        tags.push({ start: offset, after: offset + 1 + node.tag.length })
      walkAll(node.children)
    }
  }
  walkAll(template.ast.children)
  return tags
}
