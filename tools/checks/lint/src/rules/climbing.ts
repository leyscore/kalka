import { both, not, under, type PathTest } from '#lint/paths.ts'
import { rule, type RuleSet } from '#lint/rule.ts'
import { isNamed, propertyOf, stringValue } from '#lint/syntax/members.ts'
import type { ESTree, Rule } from '@oxlint/plugins'

/** Stands for a path segment only known at run time. */
const UNKNOWN = '\0'

interface ClimbingRuleSpec {
  about: string
  message: string
  files?: PathTest
  /** How many `../` an import may start with. */
  allowed: number
}

/** A rule about how far up an import or a re-export may reach. */
function climbingRule({ allowed, ...spec }: ClimbingRuleSpec): Rule {
  return rule({
    ...spec,
    visit({ flag }) {
      const check = (node: ESTree.Node, source: ESTree.Node | null): void => {
        const [climb = ''] = /^(?:\.\.\/)*/.exec(stringValue(source) ?? '') ?? []
        // A package's own manifest has no alias.
        if (climb.length / 3 > allowed && stringValue(source) !== `${climb}package.json`) flag(node)
      }
      return {
        ImportDeclaration: (node) => check(node, node.source),
        ImportExpression: (node) => check(node, node.source),
        ExportAllDeclaration: (node) => check(node, node.source),
        ExportNamedDeclaration: (node) => check(node, node.source)
      }
    }
  })
}

/** A package whose modules find each other through its `#alias/*`, never by climbing. */
function aliasOnly(alias: string, files: PathTest): Rule {
  return climbingRule({
    about: `Modules of packages/${alias} import each other through #${alias}/*.`,
    message: `Import it as #${alias}/* rather than climbing out of the folder.`,
    files,
    allowed: 0
  })
}

/** The text of a path argument, with what is only known at run time replaced by `UNKNOWN`. */
function pathText(node: ESTree.Node): string {
  if (node.type !== 'TemplateLiteral') return stringValue(node) ?? UNKNOWN
  const [head] = node.quasis
  return `${head?.value.cooked ?? UNKNOWN}${node.expressions.length > 0 ? UNKNOWN : ''}`
}

/** Whether the joined arguments go up two folders in a row, with either kind of slash. */
function climbsTwice(parts: ESTree.Node[]): boolean {
  return /(?:^|[\\/])\.\.[\\/]+\.\.(?:[\\/]|$)/.test(parts.map(pathText).join('/'))
}

/** `import.meta.url`, `.dir`, or `.dirname`, or a call or member expression built from one. */
function locatesModule(node: ESTree.Node): boolean {
  if (node.type === 'CallExpression') return node.arguments.some(locatesModule)
  if (node.type !== 'MemberExpression') return false
  if (node.object.type !== 'MetaProperty') return locatesModule(node.object)
  return ['dir', 'dirname', 'url'].includes(propertyOf(node) ?? '')
}

export const climbingRules: RuleSet = {
  'no-deep-parent-relative-imports': climbingRule({
    about: 'An import climbs one folder at most.',
    message: 'Import through an alias; ../../ hides which module owns the file.',
    allowed: 1
  }),

  'no-deep-parent-relative-paths': rule({
    about: 'A path built from import.meta climbs one folder at most.',
    message: 'Resolve this file with a helper such as repoPath() or an alias, not with ../..',
    visit: ({ flag }) => ({
      NewExpression(creation) {
        const [relative, base] = creation.arguments
        if (!relative || !base || !isNamed(creation.callee, 'URL')) return
        if (locatesModule(base) && climbsTwice([relative])) flag(creation)
      },
      CallExpression(call) {
        const base = call.arguments.findIndex(locatesModule)
        if (base !== -1 && climbsTwice(call.arguments.slice(base + 1))) flag(call)
      }
    })
  }),

  'no-core-parent-relative-imports': aliasOnly(
    'core',
    both(under('packages/core/src'), not(under('packages/core/src/kiwi/kiwi-schema')))
  ),
  'no-mcp-parent-relative-imports': aliasOnly('mcp', under('packages/mcp/src')),
  'no-vue-parent-relative-imports': aliasOnly('vue', under('packages/vue/src')),
  'no-cli-parent-relative-imports': aliasOnly('cli', under('packages/cli/src'))
}
