import { either, files, isCompositionRoot, isReactiveCode } from '#lint/paths.ts'
import { rule, type RuleSet } from '#lint/rule.ts'
import { isNamed, propertyOf } from '#lint/syntax/members.ts'

const DEFAULT_ROOT_LINES = 260

function lineLimit(option: unknown): number {
  const isLimit = typeof option === 'object' && option !== null && 'max' in option
  return isLimit && typeof option.max === 'number' ? option.max : DEFAULT_ROOT_LINES
}

/** Lines of `text`, where a final newline ends the last line rather than opening another. */
export function countLines(text: string): number {
  return text.replace(/\n$/, '').split('\n').length
}

export const composableRules: RuleSet = {
  'no-on-unmounted-in-composition-roots': rule({
    about: 'Composition roots clean up with their effect scope.',
    message: 'Clean up with tryOnScopeDispose(), which also works outside a component setup.',
    files: isCompositionRoot,
    visit: ({ flag }) => ({
      CallExpression(call) {
        if (isNamed(call.callee, 'onUnmounted')) flag(call)
      }
    })
  }),

  'no-composable-state-wrappers': rule({
    about: 'Composables build their state in place.',
    message: 'Keep this state in the composable, or extract a helper named after its domain.',
    files: isReactiveCode,
    visit: ({ flag }) => ({
      FunctionDeclaration(declaration) {
        if (/^create\w*ComposableState$/.test(declaration.id?.name ?? '')) flag(declaration)
      }
    })
  }),

  'prefer-vueuse-intervals': rule({
    about: 'Repeating timers come from VueUse.',
    message: 'Use useIntervalFn() from @vueuse/core, which stops with its scope.',
    files: isReactiveCode,
    visit: ({ flag }) => ({
      CallExpression(call) {
        const { callee } = call
        const name = callee.type === 'Identifier' ? callee.name : propertyOf(callee)
        if (name === 'setInterval' || name === 'clearInterval') flag(call)
      }
    })
  }),

  'prefer-vueuse-timeouts': rule({
    about: 'Cancellable timers in composables come from VueUse.',
    message: 'Use useTimeoutFn() from @vueuse/core, which cancels with its scope.',
    files: either(isCompositionRoot, files('src/app/shell/toast/action.ts')),
    visit: ({ flag }) => ({
      CallExpression(call) {
        if (isNamed(call.callee, 'clearTimeout')) flag(call)
      }
    })
  }),

  'max-composition-root-lines': rule({
    about: 'Composition roots stay short enough to read as a table of contents.',
    message: 'Extract domain helpers from this composition root.',
    files: isCompositionRoot,
    optionSchema: {
      type: 'object',
      properties: { max: { type: 'number' } },
      additionalProperties: false
    },
    visit: ({ code, flag, option }) => ({
      Program(program) {
        const lines = countLines(code.text)
        const limit = lineLimit(option)
        if (lines > limit)
          flag(program, `This composition root has ${lines} lines of ${limit}; extract helpers.`)
      }
    })
  })
}
