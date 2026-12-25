import { isFlag } from '#dom-css/export/markup-text'
import { uniq } from 'es-toolkit/array'
import { snakeCase } from 'es-toolkit/string'

import { liquid } from '@kalka/emit'

import { PropNames } from '../names'
import type {
  ChosenValue,
  ProjectElement,
  ProjectNode,
  ProjectProp,
  ProjectUse,
  ProjectValue
} from '../types'
import { usualValue } from '../unify'
import { claimVariable, CURRENT_PAGE, labelOf, variableName, type ThemeAssets } from './names'
import { findRun, propRole, type Components, type Run } from './runs'
import { blockSetting, type SectionSettings, type SettingValues } from './settings'

const { output, text, variable } = liquid

const ESCAPE = { name: 'escape' }
const ASSET_URL = { name: 'asset_url' }

/** The widest a merchant's own picture is asked for, twice what most screens show of one. */
const IMAGE_WIDTH = 2880

/** The prop of a snippet drawn as a block, by which the theme editor finds the block on the page. */
export const BLOCK_ATTRIBUTES = 'block_attributes'

/** Elements whose text is not for reading, or is not text to the browser. */
const NOT_WORDS = new Set(
  'svg math script style noscript template textarea select iframe title'.split(' ')
)
const RAW = new Set(['script', 'style'])

/** What all files of a theme are written with. */
export interface Theme {
  components: Components
  /** The file of the snippet that draws a component. */
  snippets: ReadonlyMap<string, string>
  assets: ThemeAssets
}

export interface MarkupPlace {
  /** The props of the component the markup is of. */
  props?: readonly ProjectProp[]
  /** Gathers what a merchant can change, in the markup of a section. */
  settings?: SectionSettings
  /** Draws a component in some way of the place's own. */
  use?: (use: ProjectUse) => liquid.LiquidNode | null
  /** What to write out in the place of a component, for what it says to be part of the file. */
  inline?: (use: ProjectUse) => ProjectNode[] | null
  /** Whether what is drawn can be a block of the theme editor. */
  isBlock?: boolean
}

/** A choice as Liquid can quote it, the same wherever it is given and asked for. */
const choiceWords = (words: string) =>
  liquid.isQuotable(words) ? words : words.replaceAll(/["{}%]/g, '')

/** The contents by what a prop chooses, the usual one being for the rest. */
function branchesOf<Content>(
  { by, values }: ChosenValue,
  written: (value: string | null) => Content
): liquid.LiquidBranch<Content>[] {
  const all = [...values.values()]
  const without = all.filter((value) => value === null).length
  // On the pages of the store itself, which no design has, an attribute that few have is not there.
  const usual = without * 2 >= all.length ? null : usualValue(values)
  const others = uniq(all).filter((value) => value !== usual)
  const branches = others.map((value): liquid.LiquidBranch<Content> => {
    const is = [...values].flatMap(([choice, own]) => (own === value ? choiceWords(choice) : []))
    return { test: { variable: variableName(by), is }, content: written(value) }
  })
  return usual === null ? branches : [...branches, { test: null, content: written(usual) }]
}

/** Writes markup of a site as Liquid, for one file. */
export class MarkupWriter {
  /** The components it draws. */
  readonly snippets = new Set<string>()
  /** Those of them that it draws as blocks. */
  readonly blocks = new Set<string>()
  /** Whether it asks which page it is on. */
  usesPage = false
  readonly #taken: Set<string>
  readonly #props: ReadonlyMap<string, ProjectProp>
  #run: Run | null = null

  constructor(
    private readonly theme: Theme,
    private readonly place: MarkupPlace = {}
  ) {
    const props = place.props ?? []
    this.#props = new Map(props.map((prop) => [prop.name, prop]))
    this.#taken = new Set(props.map(({ name }) => variableName(name)))
  }

  /** The markup of the whole file. */
  file(nodes: ProjectNode[]): liquid.LiquidNode[] {
    if (this.place.settings) this.#run = findRun(nodes, this.theme.components, this.theme.assets)
    const [root] = nodes
    const written = this.nodes(nodes)
    if (this.place.isBlock && nodes.length === 1 && root.type === 'element') {
      const [element] = written
      if (element.type === 'element') element.attributes.push({ attributes: BLOCK_ATTRIBUTES })
    }
    return written
  }

  nodes(
    nodes: ProjectNode[],
    around: { parent: ProjectElement | null; isShown: boolean; isWords: boolean } = {
      parent: null,
      isShown: false,
      isWords: true
    }
  ): liquid.LiquidNode[] {
    const run = this.#run?.list === nodes ? this.#run : null
    return nodes.flatMap((node, at): liquid.LiquidNode[] => {
      if (run && at >= run.start && at < run.end) return at === run.start ? [this.#blocks(run)] : []
      switch (node.type) {
        case 'text':
          return this.#text(node.text, around)
        case 'comment':
          return [{ type: 'comment', value: node.text }]
        case 'words':
          return [output(this.#variable(node.prop), ESCAPE)]
        case 'content':
          return [output(this.#variable(node.prop))]
        case 'use': {
          const inline = this.place.inline?.(node)
          if (inline) return this.nodes(inline, around)
          return [this.place.use?.(node) ?? this.render(node)]
        }
        default:
          return [this.#element(node, around)]
      }
    })
  }

  attributes(values: Record<string, ProjectValue>): liquid.LiquidAttribute[] {
    return Object.entries(values).map(([name, value]) => this.#attribute(name, value))
  }

  #variable(prop: string): liquid.LiquidValue {
    const name = variableName(prop)
    if (name === CURRENT_PAGE) this.usesPage = true
    return variable(name)
  }

  #element(
    node: ProjectElement,
    around: { isShown: boolean; isWords: boolean }
  ): liquid.LiquidElement {
    const { tag, attributes, children, keepsSpaces } = node
    const isWords = around.isWords && !NOT_WORDS.has(tag)
    const written = Object.entries(attributes).map(
      ([name, value]) =>
        (isWords && typeof value === 'string' && this.#edited(node, name, value)) ||
        this.#attribute(name, value)
    )
    const isShown = around.isShown || keepsSpaces === true
    const content = RAW.has(tag)
      ? children.flatMap((child): liquid.LiquidNode[] =>
          child.type === 'text' ? [{ type: 'raw', value: this.#parts(child.text) }] : []
        )
      : this.nodes(children, { parent: node, isShown, isWords })
    return { ...liquid.element(tag, written, content), keepsSpaces }
  }

  /** Text of the design with the addresses of its files as Shopify gives them. */
  #parts(words: string): liquid.LiquidPart[] {
    return this.theme.assets
      .pieces(words)
      .map((piece) =>
        'file' in piece ? output({ words: piece.file }, ASSET_URL) : text(piece.words)
      )
  }

  #attribute(name: string, value: ProjectValue): liquid.LiquidAttribute {
    const plain = (words: string): liquid.LiquidAttribute =>
      words === '' && isFlag(name)
        ? liquid.attribute(name, null)
        : { name, value: this.#parts(words) }
    if (typeof value === 'string') return plain(value)
    if ('prop' in value) {
      const prop = this.#props.get(value.prop)
      const path = variableName(value.prop)
      if (prop?.type === 'flag')
        return {
          branches: [
            { test: { variable: path, on: true }, content: [liquid.attribute(name, null)] }
          ]
        }
      const written = { name, value: [output(this.#variable(value.prop), ESCAPE)] }
      if (!prop?.optional) return written
      return { branches: [{ test: { variable: path, given: true }, content: [written] }] }
    }
    this.#variable(value.by)
    const values = [...value.values.values()]
    if (values.includes(null) || isFlag(name))
      return { branches: branchesOf(value, (words) => (words === null ? [] : [plain(words)])) }
    const branches = branchesOf(value, (words) => this.#parts(words ?? ''))
    return { name, value: [{ type: 'choice', branches }] }
  }

  // --- What a merchant can change ---

  /** Words with a setting for them, the spaces around staying where they are. */
  #text(
    words: string,
    {
      parent,
      isShown,
      isWords
    }: { parent: ProjectElement | null; isShown: boolean; isWords: boolean }
  ): liquid.LiquidNode[] {
    const { settings } = this.place
    const [, before = '', own = '', after = ''] = /^(\s*)(.*?)(\s*)$/s.exec(words) ?? []
    if (!settings || !isWords || !/[\p{L}\p{N}]/u.test(own)) return [text(words)]
    if (isShown && /[\n\r\t]| {2}/.test(own)) return [text(words)]
    const name = snakeCase(new PropNames().words(parent)) || 'text'
    const path = settings.words(name, own.replaceAll(/[ \t\n\r\f]+/g, ' '))
    if (!path) return [text(words)]
    return [text(before), output(variable(path), ESCAPE), text(after)].filter(
      (part) => part.type !== 'text' || part.value !== ''
    )
  }

  /** An attribute that a setting gives, when it is one that people change. */
  #edited(
    { tag, attributes }: ProjectElement,
    name: string,
    value: string
  ): liquid.LiquidAttribute | null {
    const { settings } = this.place
    if (!settings) return null
    if (tag === 'a' && name === 'href') {
      const path = settings.link('link', value)
      return path ? { name, value: [output(variable(path), ESCAPE)] } : null
    }
    if (tag !== 'img' || name !== 'src' || 'srcset' in attributes) return null
    return { name, value: this.#picture(settings, 'image', value) }
  }

  /** The picture a merchant chose, or else the design's. */
  #picture(settings: SectionSettings, name: string, value: string): liquid.LiquidPart[] {
    const path = settings.image(name)
    if (!path) return this.#parts(value)
    const chosen = output(variable(path), { name: 'image_url', named: { width: IMAGE_WIDTH } })
    return [
      {
        type: 'choice',
        branches: [
          { test: { variable: path, on: true }, content: [chosen] },
          { test: null, content: this.#parts(value) }
        ]
      }
    ]
  }

  /** The blocks of the section in the place of the components it starts with. */
  #blocks({ uses, between, list, start }: Run): liquid.LiquidNode {
    const [{ component }] = uses
    const known = this.theme.components.get(component)
    const given = uniq(uses.flatMap(({ props }) => Object.keys(props)))
    const props = known?.props.filter(({ name }) => given.includes(name)) ?? []
    const before: liquid.LiquidStatement[] = []
    const values = uses.map((): SettingValues => ({}))
    const passed: Record<string, liquid.LiquidValue> = {}
    const settings = props.map((prop) => {
      const id = variableName(prop.name)
      const own = uses.flatMap((use, at) => {
        const value = use.props[prop.name]
        if (typeof value !== 'string') return []
        const words = prop.type === 'choice' ? choiceWords(value) : value
        values[at][id] = prop.type === 'flag' ? true : words
        return words
      })
      const path = variable(`block.settings.${id}`)
      passed[id] = path
      if (prop.optional && prop.type === 'text') {
        // A field left empty is as a prop that was not given.
        const name = claimVariable(id, this.#taken)
        const orNone = { name: 'default', argument: null }
        before.push({ type: 'assign', name, expression: { value: path, filters: [orNone] } })
        passed[id] = variable(name)
      }
      const options = prop.options?.map(choiceWords)
      const isLink = propRole(this.theme.components, component, prop.name) === 'link'
      return blockSetting({ ...prop, options }, id, { isLink, values: own })
    })
    const type = snakeCase(component)
    if (this.place.settings)
      this.place.settings.blocks = { type, name: labelOf(type), settings, values }
    this.blocks.add(component)
    const render: liquid.LiquidRender = {
      type: 'render',
      snippet: this.#fileOf(component),
      arguments: { ...passed, [BLOCK_ATTRIBUTES]: variable('block.shopify_attributes') },
      before
    }
    const space = between?.type === 'text' ? [text(between.text)] : []
    const previous = list.at(start - 1)
    const isAfterSpace = start > 0 && previous?.type === 'text' && /\s$/.test(previous.text)
    const children = [...(isAfterSpace ? space : []), render, ...space]
    return { type: 'for', item: 'block', of: 'section.blocks', children }
  }

  // --- Snippets ---

  /** The file of the snippet for a component, which the theme then needs. */
  #fileOf(component: string): string {
    this.snippets.add(component)
    return this.theme.snippets.get(component) ?? component
  }

  /** A component as a snippet, with what the use gives it. */
  render(use: ProjectUse): liquid.LiquidRender {
    const { component, props, content } = use
    const known = new Map(
      this.theme.components.get(component)?.props.map((prop) => [prop.name, prop])
    )
    const before: liquid.LiquidStatement[] = []
    const given: Record<string, liquid.LiquidValue> = {}
    for (const [name, value] of Object.entries(props))
      given[variableName(name)] = this.#argument(component, name, value, known.get(name), before)
    for (const [name, nodes] of Object.entries(content)) {
      if (nodes.length === 0) continue
      const local = this.#local(component, name)
      before.push({ type: 'capture', name: local, markup: this.nodes(nodes) })
      given[variableName(name)] = variable(local)
    }
    return { type: 'render', snippet: this.#fileOf(component), arguments: given, before }
  }

  /** A variable of this file for what one use gives. */
  #local(component: string, prop: string): string {
    return claimVariable(`${snakeCase(component)}_${snakeCase(prop)}`, this.#taken)
  }

  #argument(
    component: string,
    name: string,
    value: ProjectValue,
    prop: ProjectProp | undefined,
    before: liquid.LiquidStatement[]
  ): liquid.LiquidValue {
    if (typeof value === 'string') {
      if (prop?.type === 'flag') return { flag: true }
      if (prop?.type === 'choice') return { words: choiceWords(value) }
      return this.#wordsArgument(component, name, value, before)
    }
    if ('prop' in value) return this.#variable(value.prop)
    this.#variable(value.by)
    const local = this.#local(component, name)
    const branches = branchesOf(value, (words): liquid.LiquidStatement[] =>
      words === null ? [] : [{ type: 'capture', name: local, words: this.#parts(words) }]
    )
    before.push(
      { type: 'assign', name: local, expression: { value: null } },
      { type: 'when', branches }
    )
    return variable(local)
  }

  #wordsArgument(
    component: string,
    name: string,
    value: string,
    before: liquid.LiquidStatement[]
  ): liquid.LiquidValue {
    const { settings } = this.place
    const label = `${snakeCase(component)}_${snakeCase(name)}`
    const role = settings ? propRole(this.theme.components, component, name) : 'other'
    const isPlain = value === value.trim() && /[\p{L}\p{N}]/u.test(value)
    let path: string | null = null
    if (settings && role === 'words' && isPlain) path = settings.words(label, value)
    if (settings && role === 'link') path = settings.link(label, value)
    if (path) return variable(path)
    const isPicture = settings && role === 'image'
    if (!isPicture && !this.theme.assets.isUsedIn(value) && liquid.isQuotable(value))
      return { words: value }
    const words = isPicture ? this.#picture(settings, label, value) : this.#parts(value)
    const local = this.#local(component, name)
    const [only] = words
    before.push(
      words.length === 1 && only.type === 'output'
        ? { type: 'assign', name: local, expression: only.expression }
        : { type: 'capture', name: local, words }
    )
    return variable(local)
  }
}
