import { uniqWith } from 'es-toolkit'
import * as v from 'valibot'

import { randomHex } from './random'

/**
 * The plan of a project: what kind of thing is made, and its pages with the sections of each, in
 * order, written before anything is drawn. It is part of the project's memory
 * (`project-memory.ts`), so the plan and the design can be told apart: a page is drawn once a
 * screen of the document has its name.
 */

export const PROJECT_KINDS = ['website', 'shop', 'app', 'mobile'] as const
/** A website, an online shop, an app used in a browser, or an app for phones. */
export type ProjectKind = (typeof PROJECT_KINDS)[number]

/** A part of a page, from its top to its bottom: `Hero`, `Testimonials`. */
export interface ProjectSection {
  id: string
  name: string
}

export interface ProjectPage extends ProjectSection {
  sections: ProjectSection[]
}

/** Bounds that keep the plan small enough to be read with every conversation. */
export const PROJECT_PLAN_LIMITS = { pages: 60, sections: 30, name: 80 } as const

const sectionSchema = v.object({
  id: v.pipe(v.string(), v.nonEmpty(), v.maxLength(64)),
  name: v.pipe(
    v.string(),
    v.transform((value) => value.trim().slice(0, PROJECT_PLAN_LIMITS.name)),
    v.nonEmpty()
  )
})

export const projectPageSchema: v.GenericSchema<unknown, ProjectPage> = v.object({
  ...sectionSchema.entries,
  sections: v.pipe(
    v.optional(v.array(v.unknown()), []),
    v.transform((items) =>
      items
        .flatMap((item) => {
          const parsed = v.safeParse(sectionSchema, item)
          return parsed.success ? [parsed.output] : []
        })
        .slice(0, PROJECT_PLAN_LIMITS.sections)
    )
  )
})

/** A page as someone gives it: names alone. */
export interface ProjectPageInput {
  name: string
  sections: readonly string[]
}

const clean = (name: string) => name.trim().slice(0, PROJECT_PLAN_LIMITS.name)
const sameName = (a: string, b: string) => clean(a).toLowerCase() === clean(b).toLowerCase()

/** A section or a page with this name, under the id it had in the plan before. */
export function plannedSection(
  name: string,
  before: readonly ProjectSection[] = []
): ProjectSection {
  const known = before.find((candidate) => sameName(candidate.name, name))
  return { id: known?.id ?? randomHex(8), name: clean(name) }
}

/**
 * The plan someone wrote whole, such as an agent: a page whose name was in the plan before keeps
 * its id, a name given twice is one page, and what has no name is left out.
 */
export function projectPagesFrom(
  inputs: readonly ProjectPageInput[],
  before: readonly ProjectPage[] = []
): ProjectPage[] {
  const named = inputs.filter((input) => clean(input.name))
  return uniqWith(named, (a, b) => sameName(a.name, b.name))
    .slice(0, PROJECT_PLAN_LIMITS.pages)
    .map((input) => ({
      ...plannedSection(input.name, before),
      sections: input.sections
        .filter(clean)
        .slice(0, PROJECT_PLAN_LIMITS.sections)
        .map((name) => plannedSection(name))
    }))
}

/** The page of the plan a screen of this name is, whatever the case of its letters. */
export const isScreenOfPage = (screenName: string, page: ProjectPage): boolean =>
  sameName(screenName, page.name)

const KIND_NAMES: Record<ProjectKind, string> = {
  website: 'a website',
  shop: 'an online shop',
  app: 'an app used in a browser on a computer',
  mobile: 'an app for phones'
}

/** The kind in words an agent reads. */
export const projectKindName = (kind: ProjectKind): string => KIND_NAMES[kind]

/** The pages as the lines of a Markdown list, each with its sections from top to bottom. */
export function projectPagesText(pages: readonly ProjectPage[]): string {
  return pages
    .map(({ name, sections }) => {
      const parts = sections.map((section) => section.name).join(', ')
      return parts ? `- ${name}: ${parts}` : `- ${name}`
    })
    .join('\n')
}
