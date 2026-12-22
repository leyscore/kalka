import { both, not, under, type PathTest } from '#lint/paths.ts'
import { importRule, type RuleSet } from '#lint/rule.ts'

/** Whether `specifier` is the package itself or one of its subpath exports. */
const belongsTo = (specifier: string, packageName: string): boolean =>
  `${specifier}/`.startsWith(`${packageName}/`)

/** Paths that leave a package to land in another one's source tree. */
const FOREIGN_SOURCE = [
  /\/packages\//,
  /^(?:\.\.\/){2,}packages\//,
  /^(?:\.\.\/)+(?:cli|core|mcp|vue)\/src\//
]

const UI_FRAMEWORKS = ['vue', '@vue', '@kalka/vue', '@tauri-apps', '@']

const isAppSource = both(under('src'), not(under('packages')))

/** Keeps `files` off the @kalka/core barrel, which loads every domain at once. */
function subpathsOnly(who: string, files: PathTest) {
  return importRule({
    about: `${who} imports the core domain it needs, not the whole barrel.`,
    files,
    complaint: (specifier) =>
      specifier === '@kalka/core'
        ? `${who} imports a @kalka/core subpath (editor, constants, io, ...), not the barrel.`
        : undefined
  })
}

export const boundaryRules: RuleSet = {
  'no-cross-package-source-imports': importRule({
    about: 'Packages meet at their public exports.',
    complaint: (specifier) =>
      FOREIGN_SOURCE.some((pattern) => pattern.test(specifier))
        ? `'${specifier}' is another package's source: import that package's public export.`
        : undefined
  }),

  'no-app-imports-in-packages': importRule({
    about: 'Workspace packages know nothing of the app.',
    files: under('packages'),
    complaint: (specifier) =>
      specifier.startsWith('@/')
        ? `'${specifier}' belongs to the app, which packages cannot depend on.`
        : undefined
  }),

  'no-core-framework-imports': importRule({
    about: 'Core runs without Vue, Tauri, or the app.',
    files: under('packages/core/src'),
    complaint: (specifier) =>
      UI_FRAMEWORKS.some((framework) => belongsTo(specifier, framework))
        ? `Core is framework-neutral and cannot import '${specifier}'.`
        : undefined
  }),

  'no-core-self-package-imports': importRule({
    about: 'Core reaches its own modules without going through its public package.',
    files: under('packages/core/src'),
    complaint: (specifier) =>
      belongsTo(specifier, '@kalka/core')
        ? 'Core imports its own modules through #core/*, not through @kalka/core.'
        : undefined
  }),

  'no-vue-self-package-imports': importRule({
    about: 'The Vue SDK reaches its own modules without going through its public package.',
    files: under('packages/vue/src'),
    complaint: (specifier) =>
      belongsTo(specifier, '@kalka/vue')
        ? `The Vue SDK imports its own modules through #vue/*, not '${specifier}'.`
        : undefined
  }),

  'no-mcp-core-barrel-imports': subpathsOnly('The MCP server', under('packages/mcp/src')),
  'no-cli-core-barrel-imports': subpathsOnly('The CLI', under('packages/cli/src')),
  'no-script-core-barrel-imports': subpathsOnly('A script', under('scripts')),
  'no-app-vue-core-barrel-imports': subpathsOnly(
    'Interface code',
    (path) => isAppSource(path) || under('packages/vue/src')(path)
  )
}
