import type { ProjectProp } from '../types'
import { claimVariable, labelOf } from './names'

export interface Setting {
  type: 'text' | 'textarea' | 'url' | 'image_picker' | 'select' | 'checkbox'
  id: string
  label: string
  default?: string
  options?: { value: string; label: string }[]
}

export type SettingValues = Record<string, string | boolean>

/** One kind of block, and the blocks a section starts with. */
export interface SectionBlocks {
  type: string
  name: string
  settings: Setting[]
  values: SettingValues[]
}

/** With more words than this, a field of one line does not show them. */
const ONE_LINE = 80

/** How many settings Shopify advises for a section at most. */
const MOST_SETTINGS = 40

const isLong = (words: string) => words.length > ONE_LINE || words.includes('\n')

/** An address that the field for one takes. A `#` or a `mailto:` is not. */
const isAddress = (words: string) => /^(?:\/|https?:\/\/)/i.test(words)

/**
 * What a merchant can change in one section, in the theme editor. Each setting is given by its
 * path, or as null for one too many, which leaves the design's own.
 */
export class SectionSettings {
  readonly list: Setting[] = []
  readonly values: SettingValues = {}
  blocks: SectionBlocks | null = null
  readonly #taken = new Set<string>()

  #add(name: string, setting: Omit<Setting, 'id' | 'label'>, value?: string): string | null {
    if (this.list.length === MOST_SETTINGS) return null
    const id = claimVariable(name, this.#taken)
    this.list.push({ ...setting, id, label: labelOf(id) })
    if (value !== undefined) this.values[id] = value
    return `section.settings.${id}`
  }

  words(name: string, value: string): string | null {
    return this.#add(name, { type: isLong(value) ? 'textarea' : 'text', default: value }, value)
  }

  /** Where a link leads, or null for one that is no page or site. */
  link(name: string, value: string): string | null {
    return isAddress(value) ? this.#add(name, { type: 'url' }, value) : null
  }

  /** A picture to show in place of the design's. */
  image(name: string): string | null {
    return this.#add(name, { type: 'image_picker' })
  }
}

/** The setting of a block that gives a snippet one of its props. */
export function blockSetting(
  prop: ProjectProp,
  id: string,
  { isLink, values }: { isLink: boolean; values: readonly string[] }
): Setting {
  const about = { id, label: labelOf(id) }
  if (prop.type === 'flag') return { type: 'checkbox', ...about }
  if (prop.type === 'choice') {
    const options = (prop.options ?? []).map((value) => ({ value, label: value }))
    return { type: 'select', ...about, options, default: options.at(0)?.value }
  }
  if (isLink && values.every(isAddress)) return { type: 'url', ...about }
  return { type: values.some(isLong) ? 'textarea' : 'text', ...about }
}
