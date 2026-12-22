import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path/posix'

import { isComponent, matching } from '#lint/paths.ts'
import { pathRule, rule, type RuleSet } from '#lint/rule.ts'
import type { ESTree } from '@oxlint/plugins'

const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/
const KEBAB_CASE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/** Source trees without components, where every folder is lowercase or kebab-case. */
const PLAIN_SOURCE =
  /\/(?:src\/app|packages\/(?:cli|core|mcp)\/src|packages\/vue\/src\/(?:canvas|controls|document|editor|i18n|internal|shared|variables))\/(.*)$/

const hasFolderCasing = (name: string): boolean => PASCAL_CASE.test(name) || KEBAB_CASE.test(name)

/** Acronyms that first-party names write in capitals, matched in the spelling to avoid. */
const LOWERED_ACRONYM =
  /(?:Acp|Ai|Api|Cli|Cors|Css|Html|Ime|Json|Jsx|Mcp|Pdf|Png|Rgb|Rpc|Rtl|Svg|Ui|Uri|Url|Xml)(?![a-z])/

/** Dependencies whose exports spell acronyms their own way. */
const FOREIGN_SPELLING_PACKAGES = new Set([
  '@agentclientprotocol/sdk',
  '@realfavicongenerator/generate-favicon',
  '@tauri-apps/plugin-clipboard-manager',
  '@tauri-apps/plugin-opener',
  '@vueuse/core',
  'culori',
  'reka-ui'
])

/** Names of theirs that first-party code uses unrenamed. */
const FOREIGN_NAMES = new Set([
  'McpServer',
  'convertToHsb',
  'convertToHsl',
  'convertToRgb',
  'formatCss',
  'formatRgb',
  'ndJsonStream',
  'openUrl',
  'useObjectUrl',
  'useUrlSearchParams',
  'writeHtml'
])

/** Whether the name was chosen elsewhere: a field of someone's object, or a package's export. */
function isGivenName(identifier: ESTree.Node): boolean {
  const { parent } = identifier
  switch (parent?.type) {
    case 'Property':
      // In shorthand, `{ url }`, the key is also a local name.
      return parent.key === identifier && !parent.computed && parent.value !== identifier
    case 'TSPropertySignature':
      return parent.key === identifier && !parent.computed
    case 'MemberExpression':
      return (
        parent.property === identifier &&
        !parent.computed &&
        parent.object.type !== 'ThisExpression'
      )
    case 'ImportSpecifier': {
      const declaration = parent.parent
      return (
        parent.imported === identifier &&
        declaration.type === 'ImportDeclaration' &&
        FOREIGN_SPELLING_PACKAGES.has(declaration.source.value)
      )
    }
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
      return true
    default:
      return false
  }
}

export const nameRules: RuleSet = {
  'vue-component-file-pascal-case': pathRule({
    about: 'Component files are PascalCase.',
    complaint: (path) =>
      isComponent(path) && !PASCAL_CASE.test(basename(path, '.vue'))
        ? 'Name this component file in PascalCase.'
        : undefined
  }),

  'component-namespace-casing': pathRule({
    about: 'Component folders are PascalCase in the SDK, and PascalCase or kebab-case in the app.',
    complaint(path) {
      const primitive = /\/packages\/vue\/src\/primitives\/([^/]+)/.exec(path)?.[1]
      if (primitive !== undefined && !PASCAL_CASE.test(primitive))
        return `Name the primitive folder '${primitive}' in PascalCase.`

      const [namespace, nested, ...rest] =
        /\/src\/components\/(.+)$/.exec(path)?.[1]?.split('/') ?? []
      if (namespace === undefined || nested === undefined) return undefined
      if (!hasFolderCasing(namespace))
        return `Name the component folder '${namespace}' in PascalCase or kebab-case.`
      const groupsDomains = namespace === 'chat' || namespace === 'properties'
      return groupsDomains && rest.length > 0 && !hasFolderCasing(nested)
        ? `Name the component folder '${namespace}/${nested}' in PascalCase or kebab-case.`
        : undefined
    }
  }),

  'non-component-source-directories-kebab-case': pathRule({
    about: 'Folders without components are lowercase or kebab-case.',
    complaint(path) {
      const folders = PLAIN_SOURCE.exec(path)?.[1]?.split('/').slice(0, -1) ?? []
      const misnamed = folders.find((folder) => !KEBAB_CASE.test(folder))
      return misnamed && `Name the source folder '${misnamed}' in lowercase or kebab-case.`
    }
  }),

  'no-component-root-sibling-folder': pathRule({
    about: 'A component with a folder of its own lives inside it.',
    complaint(path) {
      const name = /\/src\/components\/(?:chat\/|properties\/)?([A-Z][A-Za-z0-9]*)\.vue$/.exec(
        path
      )?.[1]
      return name && existsSync(join(dirname(path), name))
        ? `Move ${name}.vue into the ${name}/ folder beside it.`
        : undefined
    }
  }),

  'no-sibling-domain-prefixed-files': pathRule({
    about: 'A file named after a sibling folder belongs in that folder.',
    complaint(path) {
      const file = basename(path)
      if (!/\.(?:tsx?|vue)$/.test(file)) return undefined
      // Only the first word names the owner; `page-list` is a kind of page, not of list.
      const [domain, more] = file.replace(/(?:\.(?:spec|test))?\.\w+$/, '').split('-')
      return domain && more !== undefined && existsSync(join(dirname(path), domain))
        ? `Move ${file} into ${domain}/, which already names its domain.`
        : undefined
    }
  }),

  'no-top-level-prefixed-test-files': pathRule({
    about: 'Test suites are sorted into domain folders.',
    complaint(path) {
      const file = /\/tests\/(?:e2e|engine)\/([^/]+-[^/]+\.(?:spec|test)\.ts)$/.exec(path)?.[1]
      return file && `Give ${file} a domain folder instead of a domain prefix.`
    }
  }),

  'no-flat-kiwi-modules': pathRule({
    about: 'Kiwi modules are grouped by subdomain.',
    complaint: (path) =>
      matching(/\/packages\/core\/src\/kiwi\/(?!index\.ts$)[^/]+$/)(path)
        ? 'Put this module in a Kiwi subdomain: binary/, fig/, node-change/, instance-overrides/, or kiwi-schema/.'
        : undefined
  }),

  'no-mixed-case-acronym-identifiers': rule({
    about: 'First-party names write acronyms in capitals.',
    message: 'Write acronyms in capitals.',
    files: (path) => !path.includes('/tools/checks/lint/'),
    visit: ({ flag }) => ({
      Identifier(identifier) {
        const { name } = identifier
        if (!LOWERED_ACRONYM.test(name) || FOREIGN_NAMES.has(name)) return
        if (!isGivenName(identifier))
          flag(identifier, `Write the acronym in '${name}' in capitals.`)
      }
    })
  })
}
