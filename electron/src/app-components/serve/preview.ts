import type { AppComponent, Framework } from '../protocol'
import type { Project } from './project'

/** The page that draws one component alone, and the module it runs. */
export const PREVIEW_PATH = '/__kalka/component'
export const PREVIEW_MODULE = 'virtual:kalka-component/'

export const previewPage = (id: string) => `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body><div id="kalka-stage"></div>
<script>
globalThis.kalkaComponent = new Promise((resolve) => { globalThis.kalkaDrawn = resolve })
const failed = (said) => kalkaDrawn({ failed: said })
addEventListener('error', (event) => failed(event.message || 'load'))
</script>
<script type="module" onerror="failed('load')" src="/@id/__x00__${PREVIEW_MODULE}${encodeURIComponent(id)}"></script></body>
</html>`

/** Files apps keep their pages in. */
const PAGE = /(?:^|\/)(?:pages?|views?|routes|screens|layouts?)\/|(?:^|\/)App\.\w+$/i

/** Settings most apps wrap all their components in, without which some of them throw. */
const SURROUNDINGS: Record<Framework, { has: string; imports: string; wrap: string }[]> = {
  react: [
    {
      has: 'react-router-dom',
      imports: `import { MemoryRouter as Router } from 'react-router-dom'`,
      wrap: `tree = createElement(Router, null, tree)`
    },
    {
      has: 'react-router',
      imports: `import { MemoryRouter as Router } from 'react-router'`,
      wrap: `tree = createElement(Router, null, tree)`
    },
    {
      has: '@tanstack/react-query',
      imports: `import { QueryClient, QueryClientProvider } from '@tanstack/react-query'`,
      wrap: `tree = createElement(QueryClientProvider, { client: new QueryClient() }, tree)`
    }
  ],
  vue: [
    {
      has: 'pinia',
      imports: `import { createPinia } from 'pinia'`,
      wrap: `app.use(createPinia())`
    },
    {
      has: 'vue-router',
      imports: `import { createMemoryHistory, createRouter } from 'vue-router'`,
      wrap: `app.use(createRouter({ history: createMemoryHistory(), routes: [{ path: '/:all(.*)*', component: { render: () => null } }] }))`
    }
  ]
}

function surroundings({ framework, has }: Project) {
  const found = SURROUNDINGS[framework].filter((one) => has(one.has))
  // An app has one router, though it may list both packages.
  return found.filter(({ wrap }, at) => found.findIndex((other) => other.wrap === wrap) === at)
}

const MOUNT: Record<Framework, (around: string) => string> = {
  react: (around) => `
import { Component, createElement } from 'react'
import { createRoot } from 'react-dom/client'
class Guard extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) { fail(error) }
  render() { return this.state.failed ? null : this.props.children }
}
function mount(stage, subject, { content, ...props }) {
  let tree = createElement(subject, props, ...(content === undefined ? [] : [content]))
  ${around}
  createRoot(stage).render(createElement(Guard, null, tree))
}`,
  vue: (around) => `
import { createApp, h } from 'vue'
function mount(stage, subject, { content, ...props }) {
  const app = createApp({ render: () => h(subject, props, content === undefined ? undefined : { default: () => content }) })
  app.config.errorHandler = fail
  ${around}
  app.mount(stage)
}`
}

/** The module of a component's page: the app's styles, the component, and what reads the result. */
export function previewModule(
  project: Project,
  component: AppComponent,
  styles: readonly string[]
): string {
  const around = surroundings(project)
  const [, exportedAs = 'default'] = component.id.split('#')
  return `
${styles.map((style) => `import ${JSON.stringify(style)}`).join('\n')}
import * as source from ${JSON.stringify(`/${component.file}`)}
import { readStage } from '${PREVIEW_MODULE}reader'
${around.map(({ imports }) => imports).join('\n')}
let failure = null
function fail(error) { failure ??= error instanceof Error ? error.message : String(error) }
addEventListener('unhandledrejection', (event) => console.warn(event.reason))
${MOUNT[project.framework](around.map(({ wrap }) => wrap).join('\n  '))}
const stage = document.getElementById('kalka-stage')
const asked = JSON.parse(new URLSearchParams(location.search).get('props') ?? '{}')
try { mount(stage, source[${JSON.stringify(exportedAs)}], asked) } catch (error) { fail(error) }
readStage(stage, ${PAGE.test(component.file)}, () => failure).then(globalThis.kalkaDrawn, (error) => globalThis.kalkaDrawn({ failed: String(error) }))
`
}
