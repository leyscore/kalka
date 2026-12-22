import { boundary } from '../rule.ts'
import type { Import } from '../tree.ts'

/** Paths below any of these folders, given with their final slash, or exactly these files. */
const within =
  (...places: string[]) =>
  (path: string): boolean =>
    places.some((place) => (place.endsWith('/') ? path.startsWith(place) : path === place))

const leadsTo =
  (...places: string[]) =>
  ({ target }: Import): boolean =>
    target !== undefined && within(...places)(target)

const outside =
  (...places: string[]) =>
  (path: string): boolean =>
    !within(...places)(path)

const everywhere = (): boolean => true

/** The part of a component library that the rest of the interface builds on. */
const SHARED_UI = 'src/components/ui/'
const PROPERTY_PANEL = 'src/components/properties/'
const SCHEMA_RUNTIME = 'packages/core/src/kiwi/schema-runtime/'

const isAppComponent = (imported: Import): boolean =>
  leadsTo('src/components/')(imported) && !leadsTo(SHARED_UI)(imported)

/** The folder each package-local alias belongs to; a package's tests use its aliases as well. */
const ALIAS_HOMES: Record<string, string> = {
  '#cli/': 'packages/cli/',
  '#core/': 'packages/core/',
  '#core-tests/': 'packages/core/tests/',
  '#dom-css-tests/': 'packages/dom-css/tests/',
  '#fig/': 'packages/fig/',
  '#fig-tests/': 'packages/fig/tests/',
  '#mcp/': 'packages/mcp/src/',
  '#vue/': 'packages/vue/',
  '#vue-tests/': 'packages/vue/tests/'
}

function homeOf({ specifier }: Import): string | undefined {
  return Object.entries(ALIAS_HOMES).find(([alias]) => specifier.startsWith(alias))?.[1]
}

function leadsToGeneratedCode(imported: Import, importer: string): boolean {
  if (leadsTo('scratch/')(imported)) return true
  // The desktop shell builds its native menus from its generated files.
  if (leadsTo('electron/generated/')(imported)) return !importer.startsWith('electron/src/')
  return (
    leadsTo(SCHEMA_RUNTIME)(imported) &&
    imported.target !== `${SCHEMA_RUNTIME}index.ts` &&
    !importer.startsWith(SCHEMA_RUNTIME)
  )
}

export const boundaries = [
  boundary('no-app-imports-in-workspace-packages', {
    from: (path) => /^packages\/[^/]+\/src\//.test(path),
    forbids: leadsTo('src/'),
    message: 'A package cannot depend on the app; move what it needs into a package.'
  }),
  boundary('no-package-internals-in-app', {
    from: within('src/'),
    forbids: leadsTo('packages/'),
    message: 'The app uses packages through their public exports, such as @kalka/core/editor.'
  }),
  boundary('no-foreign-package-local-aliases', {
    from: outside('scripts/', 'tests/'),
    forbids: (imported, path) => !path.startsWith(homeOf(imported) ?? ''),
    message: "This alias is private to another package; import that package's public export."
  }),
  boundary('no-ui-imports-in-core', {
    from: within('packages/core/src/'),
    forbids: ({ specifier }) => /^(?:vue$|reka-ui$|#vue\/|@vueuse\/|@kalka\/vue)/.test(specifier),
    message: 'Core works without an interface and cannot import Vue or UI modules.'
  }),
  boundary('no-prototype-or-generated-imports', {
    from: everywhere,
    forbids: leadsToGeneratedCode,
    message:
      'Prototypes, generated desktop files, and the Kiwi schema runtime are not modules to import; use the API built on them.'
  }),

  boundary('no-app-imports-components-or-views', {
    from: within('src/app/'),
    forbids: (imported) => isAppComponent(imported) || leadsTo('src/views/')(imported),
    message: 'App services do not know the interface; let components pass them data and actions.'
  }),
  boundary('no-components-import-views', {
    from: within('src/components/'),
    forbids: leadsTo('src/views/'),
    message: 'Views are made of components, not the other way around.'
  }),
  boundary('no-views-imported-outside-entry', {
    // The editor and its router, then the pages of the desktop app's own windows.
    from: outside(
      'src/App.vue',
      'src/main.ts',
      'src/router.ts',
      'src/agent-progress.ts',
      'src/updater.ts'
    ),
    forbids: leadsTo('src/views/'),
    message: 'Only the entry points of the app open views.'
  }),
  boundary('no-non-ui-imports-in-shared-ui', {
    from: within(SHARED_UI),
    forbids: isAppComponent,
    message: 'Shared UI is built from shared UI only.'
  }),
  boundary('no-app-imports-in-shared-ui', {
    from: within(SHARED_UI),
    forbids: leadsTo('src/app/'),
    message:
      'Shared UI takes data through props and events; keep wrappers that need the app outside it.'
  }),
  boundary('no-property-panel-internals-outside-panel', {
    from: outside(PROPERTY_PANEL, 'src/components/DesignPanel.vue'),
    forbids: leadsTo(PROPERTY_PANEL),
    message: 'This belongs to the properties panel; extract neutral UI to reuse it elsewhere.'
  }),
  boundary('no-property-panel-imports-in-canvas', {
    from: within(
      'packages/vue/src/canvas/',
      'src/app/editor/canvas/',
      'src/components/EditorCanvas.vue',
      'src/components/canvas/'
    ),
    forbids: leadsTo(PROPERTY_PANEL),
    message: 'The canvas does not depend on the properties panel; extract neutral UI to share it.'
  }),

  boundary('no-engine-only-assertions-in-e2e', {
    from: within('tests/e2e/'),
    forbids: (imported) => imported.specifier === 'bun:test' || leadsTo('tests/engine/')(imported),
    message: 'E2E tests check what a user sees; assertions on inner state go to tests/engine/.'
  }),
  boundary('no-e2e-imports-in-engine-tests', {
    from: within('tests/engine/'),
    forbids: leadsTo('tests/e2e/'),
    message: 'Engine tests run without a browser and cannot use E2E tests or fixtures.'
  })
]
