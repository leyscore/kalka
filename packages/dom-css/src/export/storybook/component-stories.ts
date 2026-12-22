import { claimName, identifierName } from '#dom-css/names'
import dedent from 'dedent'

import { es } from '@kalka/emit'

import type { ComponentModel, ControlValue, GeneratedComponent } from '../components/types'
import { objectNode, stringsNode, valueNode } from '../source'
import { VARIANT_TAG } from './names'
import { playFunction } from './plays'
import { declareStory, fileHoles, printStoryFile, styleImports, type StoryFile } from './source'

const MODULE = es.parseModule(dedent`
  import type { Meta, StoryObj } from '$storybook'
  import { expect } from 'storybook/test'

  const meta = {
    title: $title,
    tags: $tags,
    component: $Component,
    parameters: $parameters,
    args: $args,
    argTypes: $argTypes
  } satisfies Meta<typeof $Component>

  export default meta
  type Story = StoryObj<typeof meta>
`)

const IMPORT_NAMED = es.parseModule(`import { $Component } from '$path'`)
const IMPORT_DEFAULT = es.parseModule(`import $Component from '$path'`)

/** Values for props, by name; one that is undefined is left to the component. */
type Args = Record<string, string | boolean | es.SyntaxNode | undefined>

/** A story to write: what it is called, and what sets it apart from the component at rest. */
interface Story {
  label: string
  args: Args
}

/** The control that Storybook offers for a prop. */
const control = (type: string) => objectNode({ control: type })

const select = (options: readonly string[]) =>
  objectNode({ control: 'select', options: stringsNode(options) })

/** The component's value as stories set it, through the prop the framework has for that. */
class StoryValue {
  readonly #value: ControlValue
  readonly #prop: string
  readonly #inList: boolean

  constructor(value: ControlValue, prop: string, inList: boolean) {
    this.#value = value
    this.#prop = prop
    this.#inList = inList
  }

  #args(value: string | number | boolean): Args {
    const node = valueNode(value)
    return { [this.#prop]: this.#inList ? es.array([node]) : node }
  }

  /** The value as the design draws it, or nothing for a choice of none. */
  atRest(): Args {
    if (this.#value.type === 'flag') return this.#args(false)
    return this.#value.default === null ? {} : this.#args(this.#value.default)
  }

  argType(): Args {
    return { [this.#prop]: this.#control() }
  }

  #control(): es.SyntaxNode {
    const value = this.#value
    if (value.type === 'choice') return select(value.options)
    if (value.type !== 'number') return control(value.type === 'text' ? 'text' : 'boolean')
    // Storybook has a range for a number, but not for one in a list.
    if (this.#inList) return control('object')
    const { min, max, step } = value
    return objectNode({ control: objectNode({ type: 'range', min, max, step }) })
  }

  /** The values worth a story of their own: turned on, at either end, each other option. */
  stories(): Story[] {
    const value = this.#value
    if (value.type === 'text') return []
    if (value.type === 'flag') return [{ label: value.name, args: this.#args(true) }]
    const others =
      value.type === 'choice'
        ? value.options.map((option) => [option, option] as const)
        : ([
            ['Minimum', value.min],
            ['Maximum', value.max]
          ] as const)
    return others
      .filter(([, other]) => other !== value.default)
      .map(([label, other]) => ({ label, args: this.#args(other) }))
  }
}

/** The stories of a component beside the one at rest: one for each thing that can be different. */
function otherStories({ disabled, props }: ComponentModel, value: StoryValue | null): Story[] {
  const stories = value?.stories() ?? []
  if (disabled) stories.push({ label: 'Disabled', args: { disabled: true } })
  for (const prop of props) {
    if (prop.type === 'variant')
      for (const option of prop.options)
        if (option !== prop.default) stories.push({ label: option, args: { [prop.name]: option } })
  }
  for (const prop of props)
    if (prop.type === 'boolean')
      stories.push({
        label: `${prop.property} ${prop.default ? 'off' : 'on'}`,
        args: { [prop.name]: !prop.default }
      })
  return stories
}

/** What all stories start from, and the control for each prop. */
function metaArgs(
  { disabled, props }: ComponentModel,
  value: StoryValue | null
): { args: Args; argTypes: Args } {
  const args: Args = { ...value?.atRest() }
  const argTypes: Args = { ...value?.argType() }
  if (disabled) {
    args.disabled = false
    argTypes.disabled = control('boolean')
  }
  for (const prop of props) {
    if (prop.type === 'slot') continue
    args[prop.name] = prop.default
    argTypes[prop.name] = prop.type === 'variant' ? select(prop.options) : control(prop.type)
  }
  return { args, argTypes }
}

export interface ComponentStories extends StoryFile {
  component: ComponentModel
  generated: Omit<GeneratedComponent, 'files'>
  /** Writes only the story at rest. */
  single: boolean
  /** Where the design can be opened, if it can. */
  designLink: string | undefined
}

/** Writes the stories of a generated component, the first of which uses it if it can be used. */
export function printComponentStories(file: ComponentStories): string {
  const { component, generated, designLink } = file
  const { entry, valueArg, valueList = false } = generated
  const value =
    component.value && valueArg ? new StoryValue(component.value, valueArg, valueList) : null
  const { args, argTypes } = metaArgs(component, value)
  const link = designLink && objectNode({ name: 'Kalka', type: 'link', url: designLink })
  const $Component = es.identifier(component.name)
  const [types, expectImport, ...declarations] = es.fill(MODULE, {
    ...fileHoles(file),
    $Component,
    $parameters: link ? objectNode({ design: es.array([link]) }) : es.OMIT,
    $args: objectNode(args),
    $argTypes: objectNode(argTypes)
  }).body

  // Names the file has already, for what it imports and declares.
  const taken = new Set([component.name, 'meta', 'Story'])
  const declare = (label: string, story: es.SyntaxNode) =>
    declareStory(claimName(identifierName(label, 'Story'), taken), story)
  const play = playFunction(component)
  const stories = declare('Default', objectNode({ play }))
  for (const { label, args: changed } of file.single ? [] : otherStories(component, value))
    stories.push(
      ...declare(label, objectNode({ tags: stringsNode([VARIANT_TAG]), args: objectNode(changed) }))
    )
  return printStoryFile([
    types,
    ...(play ? [expectImport] : []),
    ...styleImports(file.styles),
    ...es.fill(entry.named ? IMPORT_NAMED : IMPORT_DEFAULT, {
      $Component,
      $path: es.string(entry.path)
    }).body,
    ...declarations,
    ...stories
  ])
}
