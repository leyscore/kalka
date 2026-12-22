import { serializeNode } from '@kalka/dom-css/export'
import type { HTMLSource } from '@kalka/engine'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { layerElement, readElement, type PageElement } from './tree'

const FIELD_TAGS = ['input', 'textarea', 'select', 'button'] as const

export type PageFieldTag = (typeof FIELD_TAGS)[number]

/** One choice of a drop-down. */
export interface PageFieldOption {
  id: number
  label: string
  isChosen: boolean
}

/** A form control as the code of its page has it. */
export interface PageField {
  id: number
  tag: PageFieldTag
  /** The type of an `<input>` or a `<button>`, the one it has when it names none included. */
  type: string
  attributes: Readonly<Partial<Record<string, string>>>
  /** What a person finds typed in it; for a button of its own, what it says. */
  value: string
  /** The choices of a `<select>`, those in groups too. */
  options: PageFieldOption[]
}

/** A change to a form control. */
export type PageFieldEdit =
  /** A null value takes the attribute away; an empty one switches on those that say nothing. */
  | { kind: 'attribute'; name: string; value: string | null }
  | { kind: 'value'; value: string }
  | { kind: 'checked'; value: boolean }
  | { kind: 'choose' | 'removeOption'; option: number }
  | { kind: 'renameOption'; option: number; label: string }
  | { kind: 'addOption'; label: string }
  /** Puts an option where another is, those between them moving along. */
  | { kind: 'moveOption'; option: number; to: number }

const isFieldTag = (tag: string): tag is PageFieldTag =>
  (FIELD_TAGS as readonly string[]).includes(tag)

/** The elements in one, or in those in it, with this tag. */
const within = (element: PageElement, tag: string): PageElement[] =>
  element.children.flatMap((child) => (child.tag === tag ? [child] : within(child, tag)))

const DEFAULT_TYPES: Readonly<Record<PageFieldTag, string>> = {
  input: 'text',
  textarea: '',
  select: '',
  button: 'submit'
}

const escaped = (text: string) => serializeNode({ type: 'text', text })

/** Spaces as a browser shows those of an option. */
const collapsed = (text: string) => text.replaceAll(/\s+/g, ' ').trim()

const isOn = ({ attributes }: PageElement, name: string) => name in attributes

function optionsOf(select: PageElement): PageFieldOption[] {
  const options = within(select, 'option')
  const isMultiple = isOn(select, 'multiple')
  const chosen = options.filter((option) => isOn(option, 'selected'))
  // The last one the code chooses wins, and the first one shows when it chooses none.
  const shown = chosen.at(-1) ?? options.find((option) => !isOn(option, 'disabled'))
  return options.map((option) => ({
    id: option.id,
    label: option.attributes.label || collapsed(option.text),
    isChosen: isMultiple ? isOn(option, 'selected') : option === shown
  }))
}

/** A form control read from its code; null for any other element. */
export function readField(source: HTMLSource, id: number): PageField | null {
  const element = readElement(source, id)
  if (!element?.written || !isFieldTag(element.tag)) return null
  const { tag, attributes } = element
  return {
    id,
    tag,
    type: attributes.type?.toLowerCase() || DEFAULT_TYPES[tag],
    attributes,
    value: tag === 'input' ? (attributes.value ?? '') : element.text,
    options: tag === 'select' ? optionsOf(element) : []
  }
}

/** Whether a control is one a person types a line or more of text in. */
export const TYPED_INPUTS: ReadonlySet<string> = new Set([
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
  'number'
])

/** Chooses a radio button, which lets go of the others that go by its name in its form. */
function chooseRadio(source: HTMLSource, { id, attributes }: PageField): void {
  const { name } = attributes
  const typeOf = (given: PageField['attributes']) => given.type?.toLowerCase()
  const nodes = source.elements(source.outline()[0].id)
  const parents = new Map(nodes.map((node) => [node.id, node]))
  const formOf = (at: number | null): number | null => {
    const node = at === null ? undefined : parents.get(at)
    if (!node) return null
    return node.name === 'form' ? node.id : formOf(node.parent)
  }
  for (const node of nodes) {
    const isOther =
      node.name === 'input' &&
      node.id !== id &&
      name &&
      node.attributes?.name === name &&
      typeOf(node.attributes) === 'radio' &&
      formOf(node.id) === formOf(id)
    if (isOther) source.edit({ op: 'attribute', id: node.id, name: 'checked', value: null })
  }
}

function writeValue(source: HTMLSource, field: PageField, value: string): void {
  if (field.tag === 'textarea') {
    // A browser leaves out a line break right after the tag.
    const html = (value.startsWith('\n') ? '\n' : '') + escaped(value)
    source.edit({ op: 'content', id: field.id, html })
  } else if (field.tag === 'input') {
    const line = value.replaceAll(/[\r\n]+/g, ' ')
    if (line === field.value) return
    source.edit({ op: 'attribute', id: field.id, name: 'value', value: line })
  }
}

function chooseOption(source: HTMLSource, field: PageField, option: number): void {
  const isMultiple = 'multiple' in field.attributes
  const { isChosen } = field.options.find(({ id }) => id === option) ?? {}
  if (isMultiple) {
    source.edit({ op: 'attribute', id: option, name: 'selected', value: isChosen ? null : '' })
    return
  }
  for (const { id } of field.options)
    source.edit({ op: 'attribute', id, name: 'selected', value: id === option ? '' : null })
}

function renameOption(source: HTMLSource, option: number, label: string): void {
  const element = readElement(source, option)
  if (element?.attributes.label) {
    source.edit({ op: 'attribute', id: option, name: 'label', value: label })
    return
  }
  source.edit({ op: 'content', id: option, html: escaped(label) })
}

/** Where an option goes to stand at `to` among the others. */
function moveOption(source: HTMLSource, select: PageElement, option: number, to: number): void {
  const options = within(select, 'option').map(({ id }) => id)
  const from = options.indexOf(option)
  const target = options.at(to)
  if (from === -1 || target === undefined || target === option) return
  const group = [select, ...within(select, 'optgroup')].find(({ children }) =>
    children.some(({ id }) => id === target)
  )
  if (!group) return
  const beside = group.children.map(({ id }) => id)
  const before = to > from ? (beside.at(beside.indexOf(target) + 1) ?? null) : target
  source.edit({ op: 'move', id: option, parent: group.id, before })
}

/** Writes a change to a form control into its page. */
export function editField(source: HTMLSource, id: number, edit: PageFieldEdit): void {
  const field = readField(source, id)
  const element = readElement(source, id)
  if (!field || !element) return
  switch (edit.kind) {
    case 'attribute':
      source.edit({ op: 'attribute', id, name: edit.name, value: edit.value })
      break
    case 'value':
      writeValue(source, field, edit.value)
      break
    case 'checked':
      if (edit.value && field.type === 'radio') chooseRadio(source, field)
      source.edit({ op: 'attribute', id, name: 'checked', value: edit.value ? '' : null })
      break
    case 'choose':
      chooseOption(source, field, edit.option)
      break
    case 'renameOption':
      renameOption(source, edit.option, edit.label)
      break
    case 'addOption': {
      const html = `<option>${escaped(edit.label)}</option>`
      source.edit({ op: 'insert', id, before: null, html })
      break
    }
    case 'removeOption':
      source.edit({ op: 'remove', id: edit.option })
      break
    case 'moveOption':
      moveOption(source, element, edit.option, edit.to)
      break
  }
}

/**
 * Writes what a person typed over the words a control shows, `was`: its value, its placeholder
 * while it has no value, or the name of the option it shows.
 */
export function typeInField(source: HTMLSource, id: number, was: string, now: string): void {
  const field = readField(source, id)
  if (!field || was === now) return
  if (field.tag === 'select') {
    const shown = field.options.find(({ isChosen }) => isChosen)
    if (shown) renameOption(source, shown.id, now.replaceAll(/\s+/g, ' '))
    return
  }
  const isPlaceholder = field.value === '' && field.attributes.placeholder === was
  if (isPlaceholder) source.edit({ op: 'attribute', id, name: 'placeholder', value: now })
  else writeValue(source, field, now)
}

/** The control whose words a text layer shows, which are no element of the page themselves. */
export function shownField(graph: SceneGraph, text: SceneNode): PageField | null {
  if (text.type !== 'TEXT' || !text.parentId) return null
  const parent = layerElement(graph, text.parentId)
  if (!parent?.tag || parent.tag === 'button' || !isFieldTag(parent.tag)) return null
  return readField(parent.source, parent.element)
}

/** What the control a text layer shows says once nothing is typed in it. */
export function emptyFieldText(graph: SceneGraph, text: SceneNode): string {
  const field = shownField(graph, text)
  return field?.value === '' ? (field.attributes.placeholder ?? '') : ''
}
