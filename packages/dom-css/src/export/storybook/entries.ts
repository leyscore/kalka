import { claimName, identifierName } from '#dom-css/names'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { collectGroups, type StoryGroup } from './groups'
import { storyId } from './names'

/**
 * Which stories a file has: one for every variant, only the one at rest, that one and a gallery
 * of all variants, or no file at all.
 */
export const STORY_MODES = ['variants', 'single', 'gallery', 'none'] as const
export type StoryMode = (typeof STORY_MODES)[number]

/** A story file about to be written, for a plan to decide on. */
export interface StoryTarget {
  /** What the document is called, if the export was told. */
  document: string | undefined
  page: string
  /** The name of the component set or component, or what several names start with. */
  name: string
  /** The title it is going to have. */
  title: string
}

/** How to write a story file otherwise than by default. */
export interface StoryPlan {
  stories?: StoryMode
  title?: string
  /** False keeps the stories static where Vue or React would get a component for them. */
  generate?: boolean
}

export interface StoryScope {
  /** The only page to export, when it is not all of them. */
  pageId?: string
  /**
   * What the titles in the sidebar start with, as in `Pricing/Plan picker`. A document with several
   * pages of components adds the page after it, and without a name the page comes first.
   */
  document?: string
  /**
   * How each story file is written, which a caller decides, such as from rules a user wrote:
   * which stories it has and its title. Every file is written as `variants` by default.
   */
  plan?: (target: StoryTarget) => StoryPlan
}

/** The stories of one component or component set, before they are written. */
export interface StoryEntry {
  page: SceneNode
  group: StoryGroup
  title: string
  /** Its name without an ending, which a generated component has too. */
  file: string
  mode: Exclude<StoryMode, 'none'>
  generate: boolean
}

/**
 * The story files of a document. Names and titles are given out for all pages even when only one
 * is exported, so that a file is called the same either way.
 */
export function storyEntries(
  graph: SceneGraph,
  { pageId, document, plan }: StoryScope
): StoryEntry[] {
  // A page without components, such as an empty first one, does not count as a page here.
  const pages = graph
    .getPages()
    .map((page) => ({ page, groups: collectGroups(graph, page) }))
    .filter(({ groups }) => groups.length > 0)
  const sectionOf = ({ name }: SceneNode) => {
    if (document === undefined) return name
    return pages.length > 1 ? `${document}/${name}` : document
  }
  const titles = new Set<string>()
  const files = new Set<string>()
  const entries: StoryEntry[] = []
  for (const { page, groups } of pages) {
    for (const group of groups) {
      const target = {
        document,
        page: page.name,
        name: group.name,
        title: `${sectionOf(page)}/${group.name}`
      }
      const {
        stories: mode = 'variants',
        title = target.title,
        generate = true
      } = plan?.(target) ?? {}
      if (mode === 'none') continue
      entries.push({
        page,
        group,
        mode,
        generate,
        // Storybook tells titles apart by their ids, which leave out case and punctuation.
        title: claimName(title, titles, { separator: ' ', key: storyId }),
        // Many disks tell files apart without looking at case.
        file: claimName(identifierName(group.name, 'Component'), files, {
          key: (name) => name.toLowerCase()
        })
      })
    }
  }
  return pageId ? entries.filter(({ page }) => page.id === pageId) : entries
}
