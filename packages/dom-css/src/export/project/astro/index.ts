import type { ExportHTMLFile } from '#dom-css/export/bundle'
import { moduleNode } from '#dom-css/export/source'
import dedent from 'dedent'
import { uniq } from 'es-toolkit/array'

import { astro, es } from '@kalka/emit'
import { INLINE_HTML_TAGS, isHTMLTag } from '@kalka/scene-graph'

import { everyNode } from '../nodes'
import type { ProjectComponent, ProjectNode, ProjectPage, ProjectProp, SiteProject } from '../types'
import { attributesOf, markupOf, onLines } from './markup'

/** The Astro a project asks for, which this was built and compared with. */
const ASTRO_VERSION = '^7.5.3'
const NODE_VERSION = '>=22.12.0'

const LAYOUT = 'Layout'
const COMPONENTS = 'components'
const CONTROLS_SCRIPT = 'scripts/controls.js'

const IMPORT = es.parseModule("import $Name from '$path'")
const IMPORT_STYLES = es.parseModule("import '$path'")

const importOf = (name: string, path: string) =>
  es.fill(IMPORT, { $Name: es.identifier(name), $path: es.string(path) }).body

const importStyles = (path: string) => es.fill(IMPORT_STYLES, { $path: es.string(path) }).body

/** The imports of the components some markup uses, from a file in a folder of `src`. */
function componentImports(nodes: readonly ProjectNode[], from: string): es.SyntaxNode[] {
  const used = [...everyNode(nodes)].flatMap((node) => (node.type === 'use' ? node.component : []))
  return uniq(used)
    .toSorted()
    .flatMap((name) => importOf(name, `${from}/${name}.astro`))
}

const TYPES = { text: 'string', flag: 'boolean' } as const

/** `interface Props { … }` and the line that reads them. Markup comes in slots, not in props. */
function propsScript(props: readonly ProjectProp[]): es.SyntaxNode[] {
  const own = props.filter(({ type }) => type !== 'content')
  if (own.length === 0) return []
  const members = own.map((prop): [string, es.SyntaxNode, boolean] => {
    const type =
      prop.type === 'text' || prop.type === 'flag'
        ? es.parseType(TYPES[prop.type])
        : es.stringUnionType(prop.options ?? [])
    return [prop.name, type, prop.optional]
  })
  const type = es.objectType(members)
  return [
    {
      type: 'TSInterfaceDeclaration',
      id: es.identifier('Props'),
      extends: [],
      body: { type: 'TSInterfaceBody', body: type.members }
    },
    ...es.parseModule(`const { ${own.map(({ name }) => name).join(', ')} } = Astro.props`).body
  ]
}

/** Writes the files of a site as an Astro project. */
class AstroWriter {
  readonly #site: SiteProject
  /** The props that are on or off, as `Component.prop`. */
  readonly #flags: ReadonlySet<string>

  constructor(site: SiteProject) {
    this.#site = site
    this.#flags = new Set(
      site.components.flatMap(({ name, props }) =>
        props.filter(({ type }) => type === 'flag').map((prop) => `${name}.${prop.name}`)
      )
    )
  }

  #file(
    path: string,
    script: es.SyntaxNode[],
    template: astro.AstroNode[],
    keepsSpaces = this.#site.keepsSpaces
  ): ExportHTMLFile {
    const content = astro.printComponent({
      script: { ...moduleNode(script), body: script },
      template,
      keepsSpaces
    })
    return { path, content }
  }

  #markup(nodes: readonly ProjectNode[]): astro.AstroNode[] {
    return nodes.map((node) => markupOf(node, this.#flags))
  }

  component({ name, props, tree }: ProjectComponent): ExportHTMLFile {
    const script = [...componentImports(tree, '.'), ...propsScript(props)]
    return this.#file(`src/${COMPONENTS}/${name}.astro`, script, this.#markup(tree))
  }

  page(page: ProjectPage): ExportHTMLFile {
    const { layout, keepsSpaces } = this.#site
    // The layout's own styles come first, for the page's to win over them.
    const script = [
      ...importOf(LAYOUT, `../layouts/${LAYOUT}.astro`),
      ...componentImports([...page.body, ...page.head], `../${COMPONENTS}`),
      ...(page.css ? importStyles(`../styles/${page.slug}.css`) : [])
    ]
    const head = page.head.map((node) =>
      astro.element('Fragment', [{ name: 'slot', value: 'head' }], this.#markup([node]))
    )
    const body = this.#markup(page.body)
    // A space next to words or to what is in a line with them would show.
    const isTight = keepsSpaces || page.body.some((node) => isInLine(node))
    const attributes = [
      { name: 'title', value: page.title },
      ...(layout.usesPage ? [{ name: 'page', value: page.slug }] : [])
    ]
    const heads = head.flatMap((node) => (isTight ? [node] : [astro.text('\n'), node]))
    const content = [...heads, ...onLines(body, isTight)]
    return this.#file(`src/pages/${page.slug}.astro`, script, [
      astro.element(LAYOUT, attributes, content)
    ])
  }

  layout(): ExportHTMLFile {
    const { layout, pages, fontCSS, script: controls } = this.#site
    const options = pages.map(({ slug }) => slug)
    const props: ProjectProp[] = [{ name: 'title', type: 'text', optional: false }]
    if (layout.usesPage) props.push({ name: 'page', type: 'choice', optional: false, options })
    const script = [
      ...(fontCSS ? importStyles('../styles/fonts.css') : []),
      ...importStyles('../styles/global.css'),
      ...componentImports(layout.tree, `../${COMPONENTS}`),
      ...propsScript(props)
    ]
    const head = [
      astro.element('meta', [{ name: 'charset', value: 'utf-8' }]),
      astro.element('meta', [
        { name: 'name', value: 'viewport' },
        { name: 'content', value: 'width=device-width, initial-scale=1' }
      ]),
      astro.element('title', [], [astro.expression(es.identifier('title'))]),
      ...this.#markup(layout.head),
      ...(pages.some((page) => page.head.length > 0)
        ? [astro.element('slot', [{ name: 'name', value: 'head' }])]
        : [])
    ]
    const line = astro.text('\n')
    const { lang = 'en', ...attributes } = layout.html
    const root = astro.element('html', attributesOf({ lang, ...attributes }), [
      line,
      astro.element('head', [], [...head.flatMap((node) => [line, node]), line]),
      line,
      astro.element('body', attributesOf(layout.body), [
        ...this.#markup(layout.tree),
        ...(controls
          ? [line, astro.element('script', [{ name: 'src', value: `../${CONTROLS_SCRIPT}` }]), line]
          : [])
      ]),
      line
    ])
    return this.#file(`src/layouts/${LAYOUT}.astro`, script, [{ type: 'doctype' }, line, root])
  }
}

/** Whether a node is in a line of text, or could be, as far as its tag says. */
function isInLine(node: ProjectNode): boolean {
  if (node.type === 'text') return /\S/.test(node.text)
  if (node.type !== 'element') return false
  return isHTMLTag(node.tag) && INLINE_HTML_TAGS.has(node.tag)
}

const CONFIG = dedent`
  // @ts-check
  import { defineConfig } from 'astro/config'

  export default defineConfig({
    // Keeps the spaces between words and links as they were designed.
    compressHTML: false
  })
`

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

function packageFile({ name }: SiteProject): ExportHTMLFile {
  const content = json({
    name,
    type: 'module',
    version: '0.0.1',
    private: true,
    engines: { node: NODE_VERSION },
    scripts: { dev: 'astro dev', build: 'astro build', preview: 'astro preview' },
    dependencies: { astro: ASTRO_VERSION }
  })
  return { path: 'package.json', content }
}

function readme({ name, pages }: SiteProject): string {
  const list = pages.map((page) => `- \`${page.route}\`: \`src/pages/${page.slug}.astro\``)
  return [
    `# ${name}`,
    'Designed in [Kalka](https://kalka.design) and exported as an [Astro](https://astro.build) project.',
    '```sh\nnpm install\nnpm run dev\n```',
    '## Pages',
    list.join('\n'),
    'What every page shares is in `src/layouts` and `src/styles/global.css`, and what they are made of in `src/components`.'
  ].join('\n\n')
}

/** A site as an Astro project, ready for `npm install` and `npm run dev`. */
export function astroProject(site: SiteProject): ExportHTMLFile[] {
  const writer = new AstroWriter(site)
  const text = (path: string, content: string) => ({ path, content: `${content.trim()}\n` })
  return [
    packageFile(site),
    text('astro.config.mjs', CONFIG),
    {
      path: 'tsconfig.json',
      content: json({
        extends: 'astro/tsconfigs/strict',
        include: ['.astro/types.d.ts', '**/*'],
        exclude: ['dist']
      })
    },
    text('.gitignore', 'node_modules/\ndist/\n.astro/\n.env'),
    text('README.md', readme(site)),
    ...site.pages.map((page) => writer.page(page)),
    writer.layout(),
    ...site.components.map((component) => writer.component(component)),
    text('src/styles/global.css', site.css),
    ...site.pages
      .filter(({ css }) => css)
      .map(({ slug, css }) => text(`src/styles/${slug}.css`, css)),
    ...(site.script ? [text(`src/${CONTROLS_SCRIPT}`, site.script)] : []),
    ...(site.fontCSS ? [text('src/styles/fonts.css', site.fontCSS)] : []),
    ...site.fonts.map(({ path, content }) => ({ path: `src/styles/${path}`, content })),
    ...site.assets.map(({ path, content }) => ({ path: `public/${path}`, content }))
  ]
}
