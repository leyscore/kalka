import type { ExportHTMLFile } from '#dom-css/export'
import { Liquid, Tag, type TagToken, type Template, type TopLevelToken } from 'liquidjs'
import { parse, serialize, type DefaultTreeAdapterTypes } from 'parse5'

/**
 * Draws a theme as a Shopify store would, as far as the files that Kalka writes need: templates
 * in JSON and in Liquid, sections in their boxes, their settings and their blocks.
 */

interface PlacedSection {
  type: string
  settings: Record<string, unknown>
  blocks?: Record<string, { type: string; settings: Record<string, unknown> }>
  block_order?: string[]
}

interface JSONTemplate {
  wrapper?: string
  sections: Record<string, PlacedSection>
  order: string[]
}

export interface SectionSchema {
  name: string
  tag?: string
  class?: string
  settings: { type: string; id: string; default?: string }[]
  blocks?: { type: string; settings: { type: string; id: string }[] }[]
  presets?: { name: string }[]
}

const SCHEMA = /\{% schema %\}([\s\S]*)\{% endschema %\}/

export class Storefront {
  readonly #files: Map<string, string>
  readonly #liquid: Liquid

  constructor(files: readonly ExportHTMLFile[]) {
    this.#files = new Map(files.map(({ path, content }) => [path, String(content)]))
    const snippets = [...this.#files].flatMap(([path, content]) => {
      const name = /^snippets\/(.*)\.liquid$/.exec(path)?.[1]
      return name ? [[name, content]] : []
    })
    this.#liquid = new Liquid({ templates: Object.fromEntries(snippets), strictFilters: true })
    this.#liquid.registerFilter('asset_url', (file: string) => {
      this.file(`assets/${file}`)
      return `/assets/${file}`
    })
    this.#liquid.registerFilter('stylesheet_tag', (url: string) => {
      return `<link href="${url}" rel="stylesheet">`
    })
    this.#liquid.registerFilter('image_url', (image: string) => image)
    this.#skip('doc')
    this.#skip('schema')
    const draw = (name: string, template: object) => this.#fixed(name, template)
    this.#liquid.registerTag('section', {
      parse(token) {
        this.section = token.args.replaceAll(/['"\s]/g, '')
      },
      *render(context): Generator<unknown, unknown, string> {
        return yield draw(this.section, context.getSync(['template']) as object)
      }
    })
  }

  /** Has a tag draw nothing of what it holds. */
  #skip(name: string): void {
    class Skipped extends Tag {
      constructor(token: TagToken, rest: TopLevelToken[], liquid: Liquid) {
        super(token, rest, liquid)
        while (rest.length > 0) {
          const next = rest.shift()
          if (next && 'name' in next && next.name === `end${name}`) return
        }
        throw new Error(`${name} is not closed`)
      }
      override render(): string {
        return ''
      }
    }
    this.#liquid.registerTag(name, Skipped)
  }

  file(path: string): string {
    const content = this.#files.get(path)
    if (content === undefined) throw new Error(`No file ${path}`)
    return content
  }

  schema(section: string): SectionSchema {
    return JSON.parse(SCHEMA.exec(this.file(`sections/${section}.liquid`))?.[1] ?? '')
  }

  template(name: string): JSONTemplate {
    return JSON.parse(this.file(`templates/${name}.json`))
  }

  async #section(id: string, placed: PlacedSection, template: object): Promise<string> {
    const { tag = 'div', class: own = '', settings = [] } = this.schema(placed.type)
    const defaults = settings.map((setting) => [setting.id, setting.default])
    const blocks = placed.block_order?.map((block) => placed.blocks?.[block]) ?? []
    const section = {
      settings: { ...Object.fromEntries(defaults), ...placed.settings },
      blocks: blocks.map((block) => ({ ...block, shopify_attributes: '' }))
    }
    const inner = await this.#draw(`sections/${placed.type}.liquid`, { section, template })
    return `<${tag} id="shopify-section-${id}" class="shopify-section ${own}">${inner}</${tag}>`
  }

  #fixed(name: string, template: object): Promise<string> {
    const data = JSON.parse(this.file('config/settings_data.json'))
    return this.#section(
      name,
      data.current.sections[name] ?? { type: name, settings: {} },
      template
    )
  }

  async #draw(path: string, given: object): Promise<string> {
    const templates: Template[] = this.#liquid.parse(this.file(path))
    return String(await this.#liquid.render(templates, given))
  }

  /** The page at a slug of the site, with the ids and classes that only Shopify has. */
  async raw(slug: string): Promise<string> {
    const template = slug === 'index' ? { name: 'index' } : { name: 'page', suffix: slug }
    const name = slug === 'index' ? 'index' : `page.${slug}`
    let content: string
    if (this.#files.has(`templates/${name}.liquid`))
      content = await this.#draw(`templates/${name}.liquid`, { template })
    else {
      const { wrapper, sections, order } = this.template(name)
      const drawn = await Promise.all(order.map((id) => this.#section(id, sections[id], template)))
      content = wrapped(wrapper, drawn.join(''))
    }
    return this.#draw('layout/theme.liquid', {
      template,
      content_for_layout: content,
      content_for_header: '',
      request: { locale: { iso_code: 'en' } }
    })
  }

  /** What is in the body of a page, without what Shopify adds to it. */
  async body(slug: string): Promise<string> {
    return bodyOf(await this.raw(slug))
  }
}

function wrapped(wrapper: string | undefined, content: string): string {
  if (!wrapper) return content
  const [, tag, id, classes = ''] = /^(\w+)(?:#([\w-]+))?((?:\.[\w-]+)*)$/.exec(wrapper) ?? []
  const names = classes.replaceAll('.', ' ').trim()
  return `<${tag}${id ? ` id="${id}"` : ''}${names ? ` class="${names}"` : ''}>${content}</${tag}>`
}

type ParsedNode = DefaultTreeAdapterTypes.ChildNode

/** The nodes without Shopify's boxes, and with one space where any number of them draw as one. */
function plain(nodes: ParsedNode[]): ParsedNode[] {
  return nodes.flatMap((node): ParsedNode[] => {
    if ('value' in node) {
      const value = node.value.replaceAll(/[ \t\n\r\f]+/g, ' ')
      return value === ' ' ? [] : [{ ...node, value: value.trim() }]
    }
    if (!('tagName' in node)) return [node]
    const children = plain(node.childNodes)
    const isSection = node.attrs.some(({ value }) => value.startsWith('shopify-section-'))
    if (isSection && node.attrs.some(({ value }) => value.includes('kalka-unboxed')))
      return children
    const attrs = node.attrs
      .flatMap(({ name, value }) => {
        if (!isSection) return [{ name, value }]
        const own = value.replace('shopify-section', '').trim()
        return name === 'class' && own ? [{ name, value: own }] : []
      })
      .toSorted((a, b) => a.name.localeCompare(b.name))
    return [{ ...node, attrs, childNodes: children }]
  })
}

/** The body of a page in one way of writing it, to compare what two of them draw. */
export function bodyOf(html: string): string {
  const document = parse(html)
  const root = document.childNodes.find((node) => 'tagName' in node && node.tagName === 'html')
  const body =
    root && 'childNodes' in root
      ? root.childNodes.find((node) => 'tagName' in node && node.tagName === 'body')
      : undefined
  if (!body || !('childNodes' in body)) return ''
  return serialize({ ...body, childNodes: plain(body.childNodes) })
}
