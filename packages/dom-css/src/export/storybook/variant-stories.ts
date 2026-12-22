import dedent from 'dedent'

import { es } from '@kalka/emit'

import { objectNode, stringsNode, valueNode } from '../source'
import type { StoryProp } from './groups'
import {
  declareStory,
  fileHoles,
  printStoryFile,
  styleImports,
  type StoryFile,
  type StorybookFramework
} from './source'

const MODULE = es.parseModule(dedent`
  import type { Meta, StoryObj } from '$storybook'

  type Args = $Args

  const variants: Record<string, string> = $variants

  function variantHTML(args: Args): string {
    const key = JSON.stringify($key)
    const html = variants[key]
    if (html === undefined) throw new Error($missing + key)
    return html
  }

  const meta = {
    title: $title,
    tags: $tags,
    parameters: $parameters,
    args: $args,
    argTypes: $argTypes,
    render: (args) => $render
  } satisfies Meta<Args>

  export default meta
  type Story = StoryObj<Args>
`)

const GALLERY = es.parseModule(dedent`
  const labels: [string, string][] = $labels

  function galleryHTML(): string {
    const items = labels.map(
      ([key, label]) =>
        '<figure style="margin: 0; display: flex; flex-direction: column; align-items: center; gap: 8px">' +
        (variants[key] ?? '') +
        '<figcaption style="font: 12px system-ui, sans-serif; color: #6b7280">' +
        label +
        '</figcaption></figure>'
    )
    return (
      '<div style="display: flex; flex-wrap: wrap; align-items: flex-end; gap: 24px">' +
      items.join('') +
      '</div>'
    )
  }

  export const Gallery: Story = { name: 'Gallery', render: () => $render }
`)

const IMAGE = es.parseModule('const $name = new URL($path, import.meta.url).href')
const PICK = es.parseExpression('$test ? $then : $else')

/** What it takes in each framework to show HTML that is a string. */
const RENDER: Record<StorybookFramework, { source: string; from?: string }> = {
  react: {
    source: `createElement('div', { dangerouslySetInnerHTML: { __html: $html } })`,
    from: `import { createElement } from 'react'`
  },
  vue: {
    source: `{ setup: () => () => h('div', { innerHTML: $html }) }`,
    from: `import { h } from 'vue'`
  },
  html: { source: '$html' }
}

/** An arg of the stories: its type, its control, and the value that shows a certain variant. */
interface StoryArg {
  name: string
  type: es.SyntaxNode
  argType: es.SyntaxNode
  valueFor: (values: readonly string[]) => string | boolean
}

const booleanArg = (name: string, valueFor: StoryArg['valueFor']): StoryArg => ({
  name,
  type: es.parseType('boolean'),
  argType: objectNode({ control: 'boolean' }),
  valueFor
})

const argNode = (name: string): es.SyntaxNode => ({
  type: 'MemberExpression',
  object: es.identifier('args'),
  property: es.string(name),
  computed: true,
  optional: false
})

/** The args a group's stories take, and how the variant to show is found from them. */
class GroupArgs {
  readonly #args: StoryArg[] = []
  /** The value of each prop, written over `args`. */
  readonly key: es.SyntaxNode

  constructor(props: readonly StoryProp[]) {
    // A value called `disabled` has the name already, and then the state for it is just a state.
    const named = props.some(
      ({ control }) => control?.type === 'boolean' && control.name === 'disabled'
    )
    let disabledArg: StoryArg | undefined
    const picks = props.map(({ name, options, control }, at) => {
      if (control?.type === 'boolean') {
        const { on, off } = control
        this.#args.push(booleanArg(control.name, (values) => values[at] === on))
        const [$then, $else] = [es.string(on), es.string(off)]
        return es.fill(PICK, { $test: argNode(control.name), $then, $else })
      }
      const type = es.stringUnionType(options)
      if (!control) {
        const argType = objectNode({ control: 'select', options: stringsNode(options) })
        this.#args.push({ name, type, argType, valueFor: (values) => values[at] })
        return argNode(name)
      }
      const disabled = named ? undefined : control.disabled
      // Shown at rest under its `disabled`, so that turning that off leads somewhere.
      const valueFor: StoryArg['valueFor'] = (values) =>
        values[at] === disabled ? control.rest : values[at]
      const argType = objectNode({ table: objectNode({ disable: true }) })
      this.#args.push({ name, type, argType, valueFor })
      if (disabled === undefined) return argNode(name)
      disabledArg = booleanArg('disabled', (values) => values[at] === disabled)
      return es.fill(PICK, {
        $test: argNode('disabled'),
        $then: es.string(disabled),
        $else: argNode(name)
      })
    })
    if (disabledArg) this.#args.push(disabledArg)
    this.key = es.array(picks)
  }

  type(): es.SyntaxNode {
    if (this.#args.length === 0) return es.parseType('Record<string, never>')
    return es.objectType(this.#args.map(({ name, type }) => [name, type]))
  }

  argTypes(): es.SyntaxNode {
    return es.object(this.#args.map(({ name, argType }) => [name, argType]))
  }

  /** The args that show the variant with these values. */
  values(values: readonly string[]): es.SyntaxNode {
    return es.object(this.#args.map(({ name, valueFor }) => [name, valueNode(valueFor(values))]))
  }
}

/** Something to compare a story with: the design itself, or the image of a variant. */
export type StoryDesign = { link: string } | { image: number }

const imageName = (variant: number) => `design${variant}`

/** Story parameters that show designs, or undefined when there are none. */
function designParameters(designs: readonly StoryDesign[]): es.SyntaxNode | undefined {
  if (designs.length === 0) return undefined
  const entries = designs.map((design) =>
    'link' in design
      ? objectNode({ name: 'Kalka', type: 'link', url: design.link })
      : objectNode({ name: 'Design', type: 'image', url: es.identifier(imageName(design.image)) })
  )
  return objectNode({ design: es.array(entries) })
}

export interface VariantStory {
  /** What it is exported as. */
  name: string
  label: string
  tags: string[]
  /** The values of the variant it shows. */
  values: string[]
  designs: StoryDesign[]
}

export interface VariantStories extends StoryFile {
  /** What the group is called, for the error about a variant it does not have. */
  group: string
  props: StoryProp[]
  /** All variants as HTML, with the label each has in a gallery, as HTML too. */
  variants: { values: string[]; html: string; label: string }[]
  /** Paths of the images of variants, in order. */
  images: string[]
  designs: StoryDesign[]
  stories: VariantStory[]
  /** Adds a story of all variants side by side. */
  gallery: boolean
}

/** Writes stories that show a group's variants as they are drawn, picked by their args. */
export function printVariantStories(file: VariantStories): string {
  const { variants } = file
  const args = new GroupArgs(file.props)
  const { source, from = '' } = RENDER[file.framework]
  const render = (html: string) =>
    es.fill(es.parseExpression(source), { $html: es.parseExpression(html) })
  const [storybook, ...declarations] = es.fill(MODULE, {
    ...fileHoles(file),
    $Args: args.type(),
    $variants: es.object(variants.map((it) => [JSON.stringify(it.values), es.string(it.html)])),
    $key: args.key,
    $missing: es.string(`${file.group} has no variant `),
    $parameters: designParameters(file.designs) ?? es.OMIT,
    $args: args.values(variants[0].values),
    $argTypes: args.argTypes(),
    $render: render('variantHTML(args)')
  }).body
  const images = file.images.flatMap((path, at) => {
    const $name = es.identifier(imageName(at))
    return es.fill(IMAGE, { $name, $path: es.string(`./${path}`) }).body
  })
  const stories = file.stories.flatMap(({ name, label, tags, values, designs }) =>
    declareStory(
      name,
      objectNode({
        name: label,
        tags: tags.length > 0 ? stringsNode(tags) : undefined,
        parameters: designParameters(designs),
        args: args.values(values)
      })
    )
  )
  const labels = variants.map((it) => stringsNode([JSON.stringify(it.values), it.label]))
  const gallery = file.gallery
    ? es.fill(GALLERY, { $labels: es.array(labels), $render: render('galleryHTML()') }).body
    : []
  return printStoryFile([
    storybook,
    ...es.parseModule(from).body,
    ...styleImports(file.styles),
    ...images,
    ...declarations,
    ...stories,
    ...gallery
  ])
}
