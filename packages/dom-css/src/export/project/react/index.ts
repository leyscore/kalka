import type { ExportHTMLFile } from '#dom-css/export/bundle'
import { moduleNode } from '#dom-css/export/source'
import { claimName } from '#dom-css/names'
import dedent from 'dedent'
import { compact, uniq } from 'es-toolkit/array'

import { es, jsx } from '@kalka/emit'

import { jsonFile, resourceFiles, textFile } from '../files'
import { componentsIn, everyNode, plainValue } from '../nodes'
import type {
  ProjectComponent,
  ProjectElement,
  ProjectNode,
  ProjectPage,
  SiteProject
} from '../types'
import { inlineEventsFile, pageScriptFile } from './lib'
import { INLINE_EVENTS, PAGE_SCRIPT, ReactMarkup } from './markup'
import { attributeName, isCustom, valueFor } from './roles'

/** What a project asks for, which this was built and compared with. */
const DEPENDENCIES = {
  '@tanstack/react-router': '^1.172.1',
  '@tanstack/react-start': '^1.170.3',
  react: '^19.3.1',
  'react-dom': '^19.3.1'
}
const DEV_DEPENDENCIES = {
  '@types/node': '^22.0.0',
  '@types/react': '^19.3.4',
  '@types/react-dom': '^19.3.0',
  '@vitejs/plugin-react': '^6.4.0',
  nitro: '^3.0.26122300',
  typescript: '^7.1.2',
  vite: '^8.4.6'
}
const NODE_VERSION = '>=22.22.0'

const COMPONENT = es.parseModule('export function $Name() { return $markup }').body
const FUNCTION = es.parseModule('function $Name() { return $markup }').body

const PAGE_ROUTE = es.parseModule(dedent`
  export const Route = createFileRoute('$path')({
    staticData: $data,
    head: () => ($head),
    component: $Name
  })
`)

const ROOT_ROUTE = es.parseModule(dedent`
  export const Route = createRootRoute({
    head: () => ($head),
    shellComponent: RootDocument,
    notFoundComponent: () => 'This page does not exist.'
  })
`)

const WHICH_PAGE = es.parseModule(
  "const page = useMatches({ select: (matches) => matches.at(-1)?.staticData.page }) ?? '$home'"
)

/** The parts of a head that a route says as lists, by tag. */
const HEAD_LISTS: Partial<Record<string, string>> = {
  meta: 'meta',
  link: 'links',
  style: 'styles',
  script: 'scripts'
}

/** What runs the controls of the design. It listens to the document, so one is enough. */
const CONTROLS_SCRIPT = 'scripts/controls.js'
const CONTROLS: ProjectElement = {
  type: 'element',
  tag: 'script',
  attributes: { type: 'module', src: `/${CONTROLS_SCRIPT}` },
  children: []
}

type Fields = [string, es.SyntaxNode][]

/** `{ a, b }: Type` as the parameter of a function. */
function parameter(names: readonly string[], type: es.SyntaxNode): es.SyntaxNode {
  const [declaration] = es.parseModule(`(({ ${names.join(', ')} }: $Type) => {})`).body
  const pattern = es.children(es.child(declaration, 'expression'), 'params').at(0)
  if (!pattern) throw new Error('Expected a parameter')
  return es.fill(pattern, { $Type: type })
}

function withParameter(declared: readonly es.SyntaxNode[], given: es.SyntaxNode): es.SyntaxNode[] {
  return declared.map((node) => {
    const inner = es.child(node, 'declaration')
    if (inner) return { ...node, declaration: { ...inner, params: [given] } }
    return { ...node, params: [given] }
  })
}

/** Writes the files of a site as a TanStack Start project. */
class ReactWriter {
  readonly #site: SiteProject
  readonly #markup: ReactMarkup
  /** The components drawn where every space shows, such as in a `<pre>`. */
  readonly #kept: ReadonlySet<string>

  constructor(site: SiteProject) {
    this.#site = site
    this.#markup = new ReactMarkup(site)
    this.#kept = keptComponents(site)
  }

  /** A module, with imports of what its code turns out to use from React and `src/lib`. */
  #file(
    path: string,
    { imports = [], styles = [] }: { imports?: string[]; styles?: string[] },
    body: es.SyntaxNode[],
    used: readonly ProjectNode[]
  ): ExportHTMLFile {
    const up = path.startsWith('src/lib') ? '.' : '../lib'
    const names = new Set(identifiersIn(body))
    const types = ['ComponentProps', 'CSSProperties', 'ReactNode'].filter((name) => names.has(name))
    const from = path.startsWith('src/components') ? '.' : '../components'
    const lines = compact([
      ...imports,
      types.length > 0 && `import type { ${types.join(', ')} } from 'react'`,
      ...componentsIn(used).map((name) => `import { ${name} } from '${from}/${name}'`),
      names.has(INLINE_EVENTS) && `import { ${INLINE_EVENTS} } from '${up}/inline-events'`,
      names.has(PAGE_SCRIPT) && `import { ${PAGE_SCRIPT} } from '${up}/page-script'`,
      ...styles
    ])
    const program = moduleNode([...es.parseModule(lines.join('\n')).body, ...body])
    return { path, content: `${jsx.printModule(program)}\n` }
  }

  component({ name, props, tree }: ProjectComponent): ExportHTMLFile {
    const holes = {
      $Name: es.identifier(name),
      $markup: this.#markup.expression(tree, 1, { keeps: this.#kept.has(name), within: name })
    }
    const plain = COMPONENT.map((node) => es.fill(node, holes))
    const path = `src/components/${name}.tsx`
    if (props.length === 0) return this.#file(path, {}, plain, tree)
    const members = props.map((prop): [string, es.SyntaxNode, boolean] => [
      prop.name,
      this.#markup.roles.typeOf(name, prop),
      prop.optional
    ])
    const type = es.objectType(members)
    const typeName = `${name}Props`
    const declared: es.SyntaxNode = {
      type: 'TSInterfaceDeclaration',
      id: es.identifier(typeName),
      extends: [],
      body: { type: 'TSInterfaceBody', body: type.members }
    }
    const names = props.map((prop) => prop.name)
    const given = parameter(names, es.parseType(typeName))
    return this.#file(path, {}, [declared, ...withParameter(plain, given)], tree)
  }

  /** What a route puts in the head, after what the ones around it do. */
  #head(nodes: readonly ProjectNode[], meta: Fields[], sheets: readonly string[]) {
    const lists = new Map<string, es.SyntaxNode[]>([
      ['meta', meta.map((fields) => es.object(fields))]
    ])
    const add = (list: string, fields: Fields) =>
      lists.set(list, [...(lists.get(list) ?? []), es.object(fields)])
    for (const node of nodes) {
      const list = node.type === 'element' ? HEAD_LISTS[node.tag] : undefined
      if (node.type === 'element' && list) add(list, headFields(node))
    }
    for (const sheet of sheets)
      add('links', [
        ['rel', es.string('stylesheet')],
        ['href', es.identifier(sheet)]
      ])
    return es.object(
      [...lists].flatMap(([name, items]) => (items.length > 0 ? [[name, es.array(items)]] : []))
    )
  }

  page(page: ProjectPage): ExportHTMLFile {
    const { layout, components } = this.#site
    const name = claimName('Page', new Set(components.map((component) => component.name)))
    const imports = ["import { createFileRoute } from '@tanstack/react-router'"]
    const styles = page.css ? [`import pageStyles from '../styles/${page.slug}.css?url'`] : []
    const route = es.fill(PAGE_ROUTE, {
      $path: es.string(page.route),
      $data: layout.usesPage ? es.object([['page', es.string(page.slug)]]) : es.OMIT,
      $head: this.#head(
        page.head,
        [[['title', es.string(page.title)]]],
        page.css ? ['pageStyles'] : []
      ),
      $Name: es.identifier(name)
    })
    const drawn = FUNCTION.map((node) =>
      es.fill(node, {
        $Name: es.identifier(name),
        $markup: this.#markup.expression(page.body, 1)
      })
    )
    // The router takes `route` for the settings of a folder, unless it is in brackets.
    const file = page.slug === 'route' ? '[route]' : page.slug
    const path = `src/routes/${file}.tsx`
    return this.#file(path, { imports, styles }, [...route.body, ...drawn], page.body)
  }

  root(): ExportHTMLFile {
    const { layout, pages, fontCSS, script } = this.#site
    const names = ['HeadContent', 'Scripts', 'createRootRoute']
    if (layout.usesPage) names.push('useMatches')
    const imports = [`import { ${names.join(', ')} } from '@tanstack/react-router'`]
    const styles = compact([
      fontCSS && "import fontStyles from '../styles/fonts.css?url'",
      "import globalStyles from '../styles/global.css?url'"
    ])
    const meta: Fields[] = [
      [['charSet', es.string('utf-8')]],
      [
        ['name', es.string('viewport')],
        ['content', es.string('width=device-width, initial-scale=1')]
      ]
    ]
    const route = es.fill(ROOT_ROUTE, {
      $head: this.#head(
        script ? [...layout.head, CONTROLS] : layout.head,
        meta,
        compact([fontCSS && 'fontStyles', 'globalStyles'])
      )
    })
    const { lang = 'en', ...html } = layout.html
    const own = (tag: string) => jsx.element(tag, [], [], 'inline')
    const bodyElement: ProjectElement = {
      type: 'element',
      tag: 'body',
      attributes: layout.body,
      children: layout.tree
    }
    const document = [
      jsx.element('head', [], [own('HeadContent')], 2),
      this.#markup.body(bodyElement, own('Scripts'), 2)
    ]
    const attributes = this.#markup.attributes({ tag: 'html', attributes: { lang, ...html } })
    const markup = jsx.element('html', attributes, document, 1)
    const plain = FUNCTION.map((node) =>
      es.fill(node, { $Name: es.identifier('RootDocument'), $markup: markup })
    )
    const which = es.fill(WHICH_PAGE, { $home: es.string(pages[0].slug) }).body
    const drawn = plain.map((node) => {
      const block = es.child(node, 'body')
      const statements = layout.usesPage ? which : []
      return { ...node, body: { ...block, body: [...statements, ...es.children(block, 'body')] } }
    })
    const given = parameter(['children'], es.parseType('{ children: ReactNode }'))
    const written = [...route.body, ...withParameter(drawn as es.SyntaxNode[], given)]
    return this.#file('src/routes/__root.tsx', { imports, styles }, written, layout.tree)
  }
}

/** The names that some code uses, those of JSX elements included. */
function identifiersIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(identifiersIn)
  if (!es.isNode(value)) return []
  const isName = value.type === 'Identifier' || value.type === 'JSXIdentifier'
  const own = isName && typeof value.name === 'string' ? [value.name] : []
  return [...own, ...Object.values(value).flatMap(identifiersIn)]
}

/** An element of a head as the object a route takes for it. */
function headFields({ tag, attributes, children }: ProjectElement): Fields {
  const fields = Object.entries(attributes).map(([name, value]): Fields[number] => {
    const role = { tag, name }
    return [attributeName(role), valueFor(role, plainValue(value) ?? '')]
  })
  const words = children.map((child) => (child.type === 'text' ? child.text : '')).join('')
  if (words.trim()) fields.push(['children', es.string(words)])
  return fields
}

/** The components that are drawn somewhere every space shows. */
function keptComponents({ components, layout, pages }: SiteProject): Set<string> {
  const byName = new Map(components.map(({ name, tree }) => [name, tree]))
  const kept = new Set<string>()
  const keep = (nodes: readonly ProjectNode[]): void => {
    for (const name of componentsIn(nodes)) {
      if (kept.has(name)) continue
      kept.add(name)
      keep(byName.get(name) ?? [])
    }
  }
  const all = [layout.tree, ...pages.map(({ body }) => body), ...byName.values()]
  for (const node of all.flatMap((nodes) => [...everyNode(nodes)]))
    if (node.type === 'element' && node.keepsSpaces) keep(node.children)
  return kept
}

const VITE_CONFIG = dedent`
  import { tanstackStart } from '@tanstack/react-start/plugin/vite'
  import viteReact from '@vitejs/plugin-react'
  import { nitro } from 'nitro/vite'
  import { defineConfig } from 'vite'

  export default defineConfig(({ command, isPreview }) => ({
    // The preview of v0 opens the site at an address of its own, which Vite refuses unless named.
    server: { allowedHosts: ['.vercel.run'] },
    // Leaves the CSS as it was designed, without rewriting it for older browsers.
    build: { cssTarget: 'esnext' },
    plugins: [
      // Every page is written as HTML when the site is built.
      tanstackStart({ prerender: { enabled: true, crawlLinks: false } }),
      viteReact(),
      // Has the build fit the host it runs on: Vercel, Netlify, Cloudflare or a Node server. Left
      // out while the site is worked on: it refuses the pages to a preview shown in another site.
      (command === 'build' || isPreview) && nitro()
    ]
  }))
`

/** The router, and the name each page has for the layout to tell them apart. */
function routerCode({ layout, pages }: SiteProject): string {
  const slugs = pages.map(({ slug }) => `'${slug}'`).join(' | ')
  const data = [
    '',
    '  interface StaticDataRouteOption {',
    '    /** Which page it is, for what the layout draws differently on each. */',
    `    page?: ${slugs}`,
    '  }'
  ]
  return [
    "import { createRouter } from '@tanstack/react-router'",
    '',
    "import { routeTree } from './routeTree.gen'",
    '',
    'export const getRouter = () => createRouter({ routeTree, scrollRestoration: true })',
    '',
    "declare module '@tanstack/react-router' {",
    '  interface Register {',
    '    router: ReturnType<typeof getRouter>',
    '  }',
    ...(layout.usesPage ? data : []),
    '}'
  ].join('\n')
}

/** Has TypeScript know the elements of a design that are of its own making. */
function elementTypes({ components, layout, pages }: SiteProject): ExportHTMLFile[] {
  const lists = [
    layout.tree,
    ...pages.map(({ body }) => body),
    ...components.map(({ tree }) => tree)
  ]
  const tags = lists
    .flatMap((nodes) => [...everyNode(nodes)])
    .flatMap((node) => (node.type === 'element' && isCustom(node.tag) ? node.tag : []))
  if (tags.length === 0) return []
  const lines = uniq(tags)
    .toSorted()
    .map((tag) => `      '${tag}': HTMLAttributes<HTMLElement> & Record<string, unknown>`)
  const code = [
    "import type { HTMLAttributes } from 'react'\n",
    "declare module 'react' {",
    '  namespace JSX {',
    '    interface IntrinsicElements {',
    ...lines,
    '    }\n  }\n}'
  ]
  return [textFile('src/elements.d.ts', code.join('\n'))]
}

function readme({ name, pages }: SiteProject): string {
  const list = pages.map((page) => `- \`${page.route}\`: \`src/routes/${page.slug}.tsx\``)
  return [
    `# ${name}`,
    'Designed in [Kalka](https://kalka.design) and exported as a [React](https://react.dev) project on [TanStack Start](https://tanstack.com/start).',
    '```sh\nnpm install\nnpm run dev\n```',
    '## Pages',
    list.join('\n'),
    'What every page shares is in `src/routes/__root.tsx` and `src/styles/global.css`, and what they are made of in `src/components`.',
    '## Going on in Lovable or v0',
    '- **Lovable**: zip this folder without `node_modules`, then choose Import project.\n- **v0**: in the menu of the prompt, upload the zip or import the repository from GitHub.'
  ].join('\n\n')
}

/** A site as a React project on TanStack Start, ready for `npm install` and `npm run dev`. */
export function reactProject(site: SiteProject): ExportHTMLFile[] {
  const writer = new ReactWriter(site)
  const code = [
    ...site.pages.map((page) => writer.page(page)),
    writer.root(),
    ...site.components.map((component) => writer.component(component))
  ]
  const uses = (name: string) => code.some(({ content }) => String(content).includes(name))
  return [
    jsonFile('package.json', {
      name: site.name,
      type: 'module',
      version: '0.0.1',
      private: true,
      engines: { node: NODE_VERSION },
      scripts: { dev: 'vite dev', build: 'vite build', preview: 'vite preview' },
      dependencies: DEPENDENCIES,
      devDependencies: DEV_DEPENDENCIES
    }),
    textFile('vite.config.ts', VITE_CONFIG),
    jsonFile('tsconfig.json', {
      compilerOptions: {
        strict: true,
        jsx: 'react-jsx',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        lib: ['DOM', 'DOM.Iterable', 'ES2024'],
        target: 'ES2024',
        types: ['vite/client'],
        isolatedModules: true,
        skipLibCheck: true,
        noEmit: true
      },
      include: ['src', 'vite.config.ts']
    }),
    textFile('.gitignore', 'node_modules/\ndist/\n.output/\n.nitro/\n.tanstack/\n.vercel/\n.env'),
    textFile('README.md', readme(site)),
    textFile('src/router.tsx', routerCode(site)),
    ...code,
    ...elementTypes(site),
    ...(uses(PAGE_SCRIPT) ? [pageScriptFile()] : []),
    ...(uses(INLINE_EVENTS) ? [inlineEventsFile()] : []),
    ...(site.script ? [textFile(`public/${CONTROLS_SCRIPT}`, site.script)] : []),
    ...resourceFiles(site)
  ]
}
