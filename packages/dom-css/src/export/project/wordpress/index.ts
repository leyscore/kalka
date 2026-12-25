import type { ExportHTMLFile } from '#dom-css/export/bundle'
import { attributeWords } from '#dom-css/export/markup-text'
import { claimName } from '#dom-css/names'
import dedent from 'dedent'
import { intersection, uniqBy } from 'es-toolkit/array'
import { mapKeys, mapValues } from 'es-toolkit/object'
import { kebabCase, startCase } from 'es-toolkit/string'

import { attributesOn, drawnOut } from '../expand'
import { everyNode } from '../nodes'
import { isSection } from '../repeats'
import type { ProjectComponent, ProjectNode, ProjectPage, SiteProject } from '../types'
import { block, BlockWriter, type Look } from './markup'
import { editorPositions } from './positions'
import blocksScript from './theme/blocks.js?raw'
import canvas from './theme/canvas.php?raw'
import functions from './theme/functions.php?raw'

/** The WordPress a theme asks for, and the one this was built and compared with. */
const OLDEST_WORDPRESS = '6.7'
const TESTED_WORDPRESS = '7.2'
const OLDEST_PHP = '7.4'

/** The class of the wrappers that `functions.php` takes off. */
const BARE = 'kalka-bare'

/** Names WordPress gives the body, some of which designs use for something else. */
const BODY_CLASSES = attributeWords(
  'home blog archive date search page single post attachment author category tag error404 ' +
    'paged privacy-policy logged-in rtl customize-support'
)

/** An address in the markup, until it is known whether PHP or a plain template says it. */
const PAGE_ADDRESS = /%kalka-page:([\w-]+)%/g

const ROUTED = new Set(['href', 'action'])
const OPENS = /^(location\.href = ")([^"]*)("$)/

/** A page with the names it goes by in files, which WordPress wants in plain letters. */
interface ThemePage extends ProjectPage {
  key: string
  /** Its address on the site; `index` is no page there. */
  path: string
}

const plainName = (name: string): string =>
  kebabCase(name)
    .replaceAll(/[^a-z0-9-]+/g, '')
    .replaceAll(/^-+|-+$/g, '')

function themePages(pages: readonly ProjectPage[]): ThemePage[] {
  const keys = new Set<string>()
  const paths = new Set(pages.map(({ slug }) => slug))
  return pages.map((page) => {
    const isHome = page.route === '/'
    return {
      ...page,
      key: claimName(isHome ? 'home' : plainName(page.slug) || 'page', keys, { separator: '-' }),
      path: isHome ? claimName('home', paths, { separator: '-' }) : page.slug
    }
  })
}

const text = (path: string, content: string): ExportHTMLFile => ({
  path,
  content: `${content.trim()}\n`
})

const json = (path: string, value: unknown) => text(path, JSON.stringify(value, null, 2))

/** Words that can go in a comment at the head of a file, on one line. */
const headerWords = (words: string) => words.replaceAll(/\s+|\*\/|\?>/g, ' ').trim()

/** Writes the files of a site as a block theme. */
class ThemeWriter {
  readonly #site: SiteProject
  readonly #title: string
  readonly #pages: ThemePage[]
  readonly #looks: Look[] = []
  readonly #blocks: BlockWriter
  /** The file of each component that has a pattern of its own. */
  readonly #patterns = new Map<string, string>()
  readonly #parts: { name: string; title: string; area: string }[] = []
  readonly #names = new Set<string>()
  readonly #files: ExportHTMLFile[] = []

  constructor(site: SiteProject) {
    this.#site = site
    this.#title = startCase(site.name)
    this.#pages = themePages(site.pages)
    this.#blocks = this.#writer((node) => this.#section(node))
  }

  #writer(place: (node: ProjectNode) => string): BlockWriter {
    return new BlockWriter(
      (name, value) => this.#address(name, value),
      place,
      this.#looks,
      this.#site.keepsSpaces
    )
  }

  #address(name: string, value: string): string {
    if (name === 'onclick')
      return value.replace(OPENS, (_, start, to, end) => start + this.#routed(to) + end)
    return ROUTED.has(name) ? this.#routed(value) : value
  }

  #routed(address: string): string {
    const [, path = '', rest = ''] = /^([^?#]*)(.*)$/s.exec(address) ?? []
    const page = this.#pages.find(({ route }) => route === path)
    return page ? `%kalka-page:${page.key}%${rest}` : address
  }

  /** Markup with its addresses as each kind of file can say them. */
  #located(
    markup: string,
    { asset, page }: { asset: (path: string) => string; page: (key: string) => string }
  ): string {
    let located = markup
    for (const { path } of this.#site.assets)
      located = located.replaceAll(`/${path}`, () => asset(path))
    return located.replaceAll(PAGE_ADDRESS, (_, key: string) => page(key))
  }

  /** Markup for a file that PHP reads, where nothing of the design is code. */
  #php(markup: string): string {
    const words = markup.replaceAll('<?', () => "<?php echo '<?'; ?>")
    return this.#located(words, {
      asset: (path) => `<?php kalka_asset( '${path}' ); ?>`,
      page: (key) => `<?php kalka_url( '${key}' ); ?>`
    })
  }

  /** Markup for a template, which has no PHP: addresses are those of a usual WordPress. */
  #template(name: string, markup: string): void {
    const content = this.#located(markup, {
      asset: (path) => `/wp-content/themes/${this.#site.name}/assets/${path}`,
      page: (key) => {
        const page = this.#pages.find((candidate) => candidate.key === key)
        return !page || page.route === '/' ? '/' : `/${page.path}/`
      }
    })
    this.#files.push(text(`${name}.html`, content))
  }

  #slug(name: string) {
    return `${this.#site.name}/${name}`
  }

  #pattern(name: string, title: string, markup: string, details: string[] = []): void {
    const lines = [`Title: ${headerWords(title)}`, `Slug: ${this.#slug(name)}`, ...details]
    const header = lines.map((line) => ` * ${line}`).join('\n')
    this.#files.push(
      text(`patterns/${name}.php`, `<?php\n/**\n${header}\n */\n?>\n${this.#php(markup)}`)
    )
  }

  #claim(name: string, fallback: string): string {
    return claimName(plainName(name) || fallback, this.#names, { separator: '-' })
  }

  /** What stands in a page for one of its sections, which has a pattern of its own. */
  #section(node: ProjectNode): string {
    if (node.type !== 'use') return ''
    let name = this.#patterns.get(node.component)
    if (!name) {
      name = this.#claim(node.component, 'section')
      this.#patterns.set(node.component, name)
      const component = this.#site.components.find((own) => own.name === node.component)
      const markup = this.#blocks.blocks(drawnOut(this.#site, component?.tree ?? []))
      this.#pattern(name, startCase(node.component), markup, [`Categories: ${this.#site.name}`])
    }
    return block('pattern', { slug: this.#slug(name) })
  }

  #page(page: ThemePage): void {
    const isOwnSection = ({ props, tree }: ProjectComponent) =>
      props.length === 0 && tree.length === 1 && isSection(tree[0])
    const body = this.#blocks.blocks(drawnOut(this.#site, page.body, isOwnSection))
    this.#pattern(`page-${page.key}`, page.name, body, [
      `Categories: ${this.#site.name}`,
      'Block Types: core/post-content',
      'Post Types: page'
    ])
    this.#head(page.key, page.head)
  }

  #head(name: string, nodes: readonly ProjectNode[]): void {
    if (nodes.length === 0) return
    const lines = nodes.map((node) => this.#blocks.html([node]))
    this.#files.push(text(`head/${name}.php`, this.#php(lines.join('\n'))))
  }

  /** A part of the layout as a template part, which people edit once for all pages. */
  #part(node: ProjectNode): string {
    if (node.type !== 'use') return ''
    const { component } = node
    const name = this.#claim(component, 'part')
    const title = startCase(component)
    const markup = this.#blocks.blocks(drawnOut(this.#site, [node]))
    this.#pattern(name, title, markup, ['Inserter: no'])
    this.#template(`parts/${name}`, block('pattern', { slug: this.#slug(name) }))
    const tree = this.#site.components.find((own) => own.name === component)?.tree
    const tag = tree?.[0]?.type === 'element' ? tree[0].tag : ''
    const area = tag === 'header' || tag === 'footer' ? tag : 'uncategorized'
    this.#parts.push({ name, title, area })
    return block('template-part', { slug: name, tagName: 'div', className: BARE })
  }

  /** The layout as blocks, with something in the place of what a page has of its own. */
  #layout(): (content: string) => string {
    const place = '%kalka-content%'
    const writer = this.#writer((node) => (node.type === 'content' ? place : this.#part(node)))
    const markup = writer.blocks(this.#site.layout.tree)
    return (content) => markup.replace(place, () => content)
  }

  #templates(): void {
    const layout = this.#layout()
    const { tree } = this.#site.layout
    const hasMain = [...everyNode(tree)].some(
      (node) => node.type === 'element' && node.tag === 'main'
    )
    const tagName = hasMain ? 'div' : 'main'
    const column = (inner: string) => {
      const sides = { top: '4rem', right: '1.5rem', bottom: '4rem', left: '1.5rem' }
      const style = Object.entries(sides).map(([side, size]) => `padding-${side}:${size}`)
      const settings = {
        ...(hasMain ? {} : { tagName }),
        style: { spacing: { padding: sides } },
        layout: { type: 'constrained' }
      }
      const html = `<${tagName} class="wp-block-group" style="${style.join(';')}">${inner}</${tagName}>`
      return block('group', settings, html)
    }
    const heading = block('post-title', { level: 1 })
    const missing = '<h1 class="wp-block-heading">404</h1>'
    const posts = [
      block('post-title', { isLink: true }),
      block('post-date', {}),
      block('post-excerpt', {})
    ]
    const query = [
      block('post-template', {}, posts.join('')),
      block(
        'query-pagination',
        {},
        block('query-pagination-previous', {}) + block('query-pagination-next', {})
      )
    ]
    const list = block(
      'query',
      { query: { inherit: true } },
      `<div class="wp-block-query">${query.join('')}</div>`
    )
    this.#template(
      'templates/page',
      layout(block('post-content', { className: BARE, layout: { type: 'default' } }))
    )
    this.#template('templates/index', layout(column(list)))
    this.#template('templates/single', layout(column(heading + block('post-content', {}))))
    this.#template(
      'templates/404',
      layout(
        column(
          block('heading', { level: 1 }, missing) +
            block('search', { label: '404', showLabel: false })
        )
      )
    )
  }

  /** What `functions.php` knows of the design. */
  #data(): ExportHTMLFile {
    const { html, body } = this.#site.layout
    const assets = (attributes: Record<string, string>) =>
      mapValues(attributes, (value) =>
        this.#located(value, { asset: (path) => `%kalka-assets%/${path}`, page: () => '' })
      )
    const pages = this.#pages.map((page) => [
      page.key,
      {
        name: page.name,
        title: page.title,
        slug: page.path,
        pattern: this.#slug(`page-${page.key}`),
        html: assets(attributesOn(html, page.slug)),
        body: assets(attributesOn(body, page.slug))
      }
    ])
    const keys = new Map(this.#pages.map(({ slug, key }) => [slug, key]))
    const looks = this.#looks.map((look) =>
      mapValues(look, (values) => mapKeys(values, (_, slug) => keys.get(slug) ?? slug))
    )
    return json('site.json', {
      id: this.#site.name,
      name: this.#title,
      home: this.#pages.find(({ route }) => route === '/')?.key ?? this.#pages[0].key,
      pages: Object.fromEntries(pages),
      looks,
      classes: this.#takenClasses()
    })
  }

  /** The classes of WordPress's body that the design has rules for. */
  #takenClasses(): string[] {
    const sheets = [this.#site.css, ...this.#pages.map(({ css }) => css)].join('\n')
    const named = [...sheets.matchAll(/\.(-?[a-z_][\w-]*)/gi)].map(([, name]) => name)
    return intersection(BODY_CLASSES, named)
  }

  #sheets(): ExportHTMLFile[] {
    const { css, fontCSS, script } = this.#site
    const located = (sheet: string) =>
      this.#located(sheet, { asset: (path) => `../${path}`, page: () => '' })
    const sheet = (name: string, rules: string) => {
      const positions = editorPositions(rules)
      return [
        ...(rules ? [text(`assets/css/${name}.css`, located(rules))] : []),
        ...(positions ? [text(`assets/css/editor-${name}.css`, positions)] : [])
      ]
    }
    return [
      ...sheet('site', css),
      ...(script ? [text('assets/js/controls.js', script)] : []),
      ...(fontCSS ? [text('assets/css/fonts.css', fontCSS)] : []),
      ...this.#pages.flatMap((page) => sheet(`page-${page.key}`, page.css))
    ]
  }

  files(): ExportHTMLFile[] {
    // The names of the parts come first, being those that people see most.
    this.#templates()
    for (const page of this.#pages) this.#page(page)
    this.#head('site', this.#site.layout.head)
    return [
      text('style.css', this.#styleHeader()),
      this.#themeSettings(),
      this.#data(),
      text('functions.php', functions),
      text('canvas.php', canvas),
      text('blocks.js', blocksScript),
      text('README.md', this.#readme()),
      ...this.#files,
      ...this.#sheets(),
      ...this.#site.fonts.map(({ path, content }) => ({ path: `assets/css/${path}`, content })),
      ...this.#site.assets.map(({ path, content }) => ({ path: `assets/${path}`, content }))
    ]
  }

  #styleHeader(): string {
    return dedent`
      /*
      Theme Name: ${this.#title}
      Description: Designed in Kalka.
      Version: 1.0
      Requires at least: ${OLDEST_WORDPRESS}
      Tested up to: ${TESTED_WORDPRESS}
      Requires PHP: ${OLDEST_PHP}
      Text Domain: ${this.#site.name}
      */

      /* The styles of the design are in assets/css. */
    `
  }

  #themeSettings(): ExportHTMLFile {
    const colors = [...this.#site.css.matchAll(/--([\w-]+)\s*:\s*(#[\da-f]{3,8})\s*[;}]/gi)].map(
      ([, name, color]) => ({ slug: kebabCase(name), name: startCase(name), color })
    )
    const palette = uniqBy(colors, ({ slug }) => slug)
    return json('theme.json', {
      $schema: 'https://schemas.wp.org/trunk/theme.json',
      version: 3,
      settings: {
        appearanceTools: true,
        ...(palette.length > 0 ? { color: { palette } } : {}),
        layout: { contentSize: '720px', wideSize: '1200px' },
        // The design says how far apart its boxes are.
        spacing: { blockGap: null }
      },
      templateParts: this.#parts
    })
  }

  #readme(): string {
    const list = this.#pages.map(
      ({ name, key }) => `- ${headerWords(name)}: \`patterns/page-${key}.php\``
    )
    return [
      `# ${this.#title}`,
      'Designed in [Kalka](https://kalka.design) and exported as a WordPress block theme.',
      '## Install',
      'In WordPress, open Appearance, Themes, Add New Theme, Upload Theme, choose the zip and activate the theme. To install a folder instead, copy it to `wp-content/themes`.',
      'Activating it makes the pages of the design, and has its home page be that of the site unless you had chosen one. A page you already have at the same address is left alone, and the one of the design waits as a draft.',
      '## Edit',
      'Texts, links and images are edited in Pages, and what all pages share in Appearance, Editor. Drawings and form fields are HTML blocks. Forms are not sent anywhere until a plugin or your code takes them.',
      '## Pages',
      list.join('\n'),
      'A page follows its file until it is edited in WordPress, which then keeps its own copy.'
    ].join('\n\n')
  }
}

/** A site as a WordPress block theme, its files as they are in the folder of the theme. */
export function wordpressTheme(site: SiteProject): ExportHTMLFile[] {
  return new ThemeWriter(site).files()
}
