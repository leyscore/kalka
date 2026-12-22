import { rule } from '#lint/rule.ts'
import { bindingOf } from '#lint/syntax/bindings.ts'
import { propertyOf } from '#lint/syntax/members.ts'
import type { ESTree, SourceCode } from '@oxlint/plugins'

const REPLACES_MODULE = new Set(['doMock', 'mock', 'module', 'unstable_mockModule'])

/** The mocking object of each test framework, by the module that exports it. */
const MOCKERS = new Map([
  ['@jest/globals', ['jest']],
  ['bun:test', ['jest', 'mock']],
  ['vitest', ['vi', 'vitest']]
])

/** What the frameworks define without an import. */
const GLOBAL_MOCKERS = new Set(['jest', 'mock', 'vi'])

function importsMocker(specifier: ESTree.Node): boolean {
  if (specifier.type !== 'ImportSpecifier' || specifier.parent.type !== 'ImportDeclaration')
    return false
  const { imported } = specifier
  const name = imported.type === 'Identifier' ? imported.name : imported.value
  return MOCKERS.get(specifier.parent.source.value)?.includes(name) ?? false
}

/** Whether `node` is a framework's mocking object, under whatever name it was imported. */
function isMocker(node: ESTree.Node, code: SourceCode): boolean {
  if (node.type !== 'Identifier') return false
  const definitions = bindingOf(code, node)?.defs ?? []
  if (definitions.length === 0) return GLOBAL_MOCKERS.has(node.name)
  return definitions.some((definition) => importsMocker(definition.node))
}

export const noModuleMocking = rule({
  about: 'Tests replace dependencies through real interfaces, not through the module registry.',
  message:
    'Inject this dependency instead of mocking its module; mock.restore() does not undo mock.module() in Bun.',
  visit: ({ code, flag }) => ({
    CallExpression(call) {
      const { callee } = call
      if (callee.type !== 'MemberExpression') return
      if (REPLACES_MODULE.has(propertyOf(callee) ?? '') && isMocker(callee.object, code)) flag(call)
    }
  })
})
