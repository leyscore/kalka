import { files, not, under } from '#lint/paths.ts'
import { rule, type RuleSet } from '#lint/rule.ts'
import { isNamed, propertyOf, readsMember } from '#lint/syntax/members.ts'
import type { ESTree } from '@oxlint/plugins'

const isTypeofWindow = (node: ESTree.Node): boolean =>
  node.type === 'UnaryExpression' && node.operator === 'typeof' && isNamed(node.argument, 'window')

export const platformRules: RuleSet = {
  'no-math-random': rule({
    about: 'Randomness comes from the crypto API.',
    message: 'Math.random() is predictable and collides; use crypto.getRandomValues().',
    visit: ({ flag }) => ({
      CallExpression(call) {
        if (readsMember(call.callee, ['Math'], ['random'])) flag(call)
      }
    })
  }),

  'no-typeof-window-check': rule({
    about: 'Platform detection has one home, the constants module.',
    message: 'Test IS_BROWSER or IS_TAURI from the constants instead of typeof window.',
    files: not(files('packages/core/src/constants/environment.ts')),
    visit: ({ flag }) => ({
      BinaryExpression(comparison) {
        const { left, operator, right } = comparison
        if (operator !== '===' && operator !== '!==') return
        if (isTypeofWindow(left) || isTypeofWindow(right)) flag(comparison)
      }
    })
  }),

  'no-direct-storage-access': rule({
    about: 'Web storage is reached through the module that owns the stored data.',
    message: 'Go through a storage module instead of touching web storage here.',
    files: not(
      files(
        'packages/vue/src/i18n/locale.ts',
        'src/app/ai/chat/storage.ts',
        'src/app/cache/index.ts',
        'src/app/settings/credentials/storage.ts',
        'src/app/shell/layout-storage.ts',
        'src/app/storage/legacy-names.ts'
      )
    ),
    visit: ({ flag }) => ({
      Identifier(identifier) {
        if (!isNamed(identifier, 'localStorage', 'sessionStorage')) return
        const { parent } = identifier
        const isKey = parent.type === 'Property' && !parent.computed && parent.key === identifier
        if (!isKey) flag(identifier)
      }
    })
  }),

  'no-core-browser-globals': rule({
    about: 'Core touches the browser only in its platform modules.',
    message: 'Core has no browser; put this behind one of its platform modules.',
    files: (path) =>
      under('packages/core/src')(path) &&
      !files(
        'packages/core/src/canvas/renderer/encode.ts',
        'packages/core/src/constants/environment.ts',
        'packages/core/src/editor/create.ts',
        'packages/core/src/figma-api/viewport.ts',
        'packages/core/src/profiler/render-profiler.ts',
        'packages/core/src/text/font/browser-faces.ts',
        'packages/core/src/text/font/installed.ts'
      )(path),
    visit: ({ flag }) => ({
      Identifier(identifier) {
        if (isNamed(identifier, 'document', 'navigator', 'window')) flag(identifier)
      }
    })
  }),

  'no-reflect-delete-global-this-outside-tests': rule({
    about: 'Only tests remove globals.',
    message: 'Isolate platform state behind a boundary rather than deleting it from globalThis.',
    files: not(under('tests')),
    visit: ({ flag }) => ({
      CallExpression(call) {
        if (!readsMember(call.callee, ['Reflect'], ['deleteProperty'])) return
        if (isNamed(call.arguments[0], 'globalThis')) flag(call)
      }
    })
  }),

  'no-bun-globals-in-cli': rule({
    about: 'The published CLI also runs on Node.',
    message: 'The CLI runs on Node too: use a node: module instead of the Bun global.',
    files: under('packages/cli/src'),
    visit: ({ flag }) => ({
      MemberExpression(member) {
        if (isNamed(member.object, 'Bun')) flag(member)
      }
    })
  }),

  'no-direct-kalka-window-internals': rule({
    about: 'The __KALKA globals are private to the browser bridge.',
    message:
      'Reach the page through src/app/browser-bridge.ts, or tests/helpers/store.ts in tests, not its __KALKA globals.',
    visit: ({ flag }) => ({
      MemberExpression(member) {
        if (propertyOf(member)?.startsWith('__KALKA')) flag(member)
      }
    })
  }),

  'no-direct-kalka-browser-store': rule({
    about: 'The page API hands out its store through getStore().',
    message: 'Call window.kalka.getStore(); the store property is not part of the page API.',
    visit: ({ flag }) => ({
      MemberExpression(member) {
        if (propertyOf(member) !== 'store') return
        if (readsMember(member.object, ['globalThis', 'window'], ['kalka'])) flag(member)
      }
    })
  }),

  'no-silent-catch': rule({
    about: 'A caught error leaves a trace.',
    message: 'This catch hides the error: log it, rethrow it, or say why with an ignore comment.',
    visit: ({ flag }) => ({
      CatchClause(clause) {
        if (clause.body.body.every(({ type }) => type === 'EmptyStatement')) flag(clause)
      }
    })
  }),

  'no-raw-console-format': rule({
    about: 'CLI output is formatted by the agentfmt helpers.',
    message: 'Build this line with the agentfmt helpers (bold, dim, kv, entity, ...).',
    visit: ({ flag }) => ({
      CallExpression(call) {
        if (!readsMember(call.callee, ['console'], ['log'])) return
        const assembled = call.arguments.some(
          (argument) =>
            (argument.type === 'TemplateLiteral' && argument.expressions.length > 0) ||
            (argument.type === 'BinaryExpression' && argument.operator === '+')
        )
        if (assembled) flag(call)
      }
    })
  })
}
