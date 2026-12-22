import { basename } from 'node:path/posix'

import { placement, rule } from '../rule.ts'

const ROOT_GUIDES = new Set([
  'AGENTS.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'README.md',
  'SECURITY.md'
])

/** Folders where a common first word is a naming scheme, not a domain. */
const NAMING_SCHEMES = new Map([
  ['packages/core/src/lint/rules', 'no'],
  ['tests/engine', 'visual']
])

/** How many files may share a first word before they need a folder. */
const PREFIXED_FILES = 2

/** The first word of a kebab-case file name, without its extensions. */
function firstWord(file: string): string | undefined {
  return /^([a-z][a-z0-9]+)-[a-z0-9-]+(?:\.(?:bench|spec|test))?\.(?:vue|[cm]?[jt]sx?)$/.exec(
    file
  )?.[1]
}

/** What each folder of `tests/` holds. */
const TEST_HOMES: { folder: string; accepts: RegExp; holds: string }[] = [
  { folder: 'tests/e2e/', accepts: /(?:\.spec|\/fixtures)\.ts$/, holds: '*.spec.ts' },
  { folder: 'tests/figma/', accepts: /\.spec\.ts$/, holds: '*.spec.ts' },
  {
    folder: 'tests/engine/',
    accepts: /(?:\.test|\.bench|\/helpers|\/visual\/[^/]+)\.ts$/,
    holds: '*.test.ts, *.bench.ts, helpers.ts, and scripts under visual/'
  },
  { folder: 'tests/app/', accepts: /\.test\.ts$/, holds: '*.test.ts' },
  { folder: 'tests/integration/', accepts: /\.test\.ts$/, holds: '*.test.ts' },
  { folder: 'tests/helpers/', accepts: /./, holds: 'any helper' }
]

const TOOL =
  /^tools\/(?:checks|ci|dev|generate|release)\/[a-z0-9]+(?:-[a-z0-9]+)*\/(?:src\/|tests\/(?:helpers\/|.*\.test\.ts$))/

export const placements = [
  rule('prefer-domain-folders-over-filename-prefixes', function* ({ folders }) {
    for (const { absolutePath, files, path } of folders) {
      for (const [word, group] of Map.groupBy(files, firstWord)) {
        if (!word || group.length <= PREFIXED_FILES || NAMING_SCHEMES.get(path) === word) continue
        yield {
          message: `${group.length} files here start with ${word}-; give them a ${word}/ folder.`,
          location: { path: absolutePath }
        }
      }
    }
  }),

  rule('no-root-markdown-clutter', function* ({ paths }) {
    for (const [path, absolutePath] of paths) {
      if (path.includes('/') || !path.endsWith('.md') || ROOT_GUIDES.has(path)) continue
      yield {
        message: 'Lasting documentation goes to packages/docs, and notes to scratch.',
        location: { path: absolutePath }
      }
    }
  }),

  rule('scripts-are-entrypoint-shims', function* ({ sources }) {
    const shim = /^#!\/usr\/bin\/env bun\s+import (['"])\.\.\/tools\/[^'"]+\1\s*;?$/
    for (const { absolutePath, path, text } of sources) {
      if (path.startsWith('scripts/') && !shim.test(text.trim()))
        yield {
          message: 'A root script only imports its tool; the code goes to tools/<role>/<domain>.',
          location: { path: absolutePath }
        }
    }
  }),

  placement('strict-tools-layout', (path) =>
    path.startsWith('tools/') && !TOOL.test(path)
      ? 'Tools are laid out as tools/<checks|ci|dev|generate|release>/<kebab-case-domain>/, with src/, tests/**/*.test.ts, and tests/helpers/.'
      : undefined
  ),

  placement('strict-test-file-placement', (path) => {
    if (!path.startsWith('tests/')) return undefined
    if (/\.(?:profile|tmp)\./.test(basename(path)))
      return 'Temporary and profiling tests are not committed; keep them in scratch/.'
    const home = TEST_HOMES.find(({ folder }) => path.startsWith(folder))
    if (!home)
      return `Tests have a folder each: ${TEST_HOMES.map(({ folder }) => folder).join(', ')}.`
    return home.accepts.test(path) ? undefined : `${home.folder} holds ${home.holds}.`
  })
]
