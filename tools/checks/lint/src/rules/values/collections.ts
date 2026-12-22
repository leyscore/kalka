import { rule } from '#lint/rule.ts'
import { isRuntimeGlobal } from '#lint/syntax/bindings.ts'
import { ancestors, propertyOf } from '#lint/syntax/members.ts'
import type { ESTree, SourceCode } from '@oxlint/plugins'

/** Methods whose result is an array whatever they are called on. */
const MAKES_ARRAY = /^(?:concat|filter|flat|flatMap|map|slice|split|toReversed|toSorted|toSpliced)$/

/** Methods whose result is an iterator: its `filter` is not an array's, so `compact` can't take it. */
const MAKES_ITERATOR = /^(?:entries|keys|matchAll|values)$/

/** Playwright methods that send their callback to the page, where this module's imports are absent. */
const RUNS_IN_PAGE = /^(?:\$\$eval|\$eval|addInitScript|evaluate|evaluateHandle|waitForFunction)$/

const callsMethod = (node: ESTree.Node | null | undefined, methods: RegExp): boolean =>
  node?.type === 'CallExpression' && methods.test(propertyOf(node.callee) ?? '')

/** `new Set(list)`, where the syntax alone shows that `list` is an array. */
function isSetOfList(node: ESTree.Node | null | undefined, code: SourceCode): boolean {
  if (node?.type !== 'NewExpression' || !isRuntimeGlobal(code, node.callee, 'Set')) return false
  const [list, ...rest] = node.arguments
  return rest.length === 0 && (list?.type === 'ArrayExpression' || callsMethod(list, MAKES_ARRAY))
}

function runsInPage(node: ESTree.Node): boolean {
  let inner = node
  for (const outer of ancestors(node)) {
    const isCallback =
      inner.type === 'ArrowFunctionExpression' || inner.type === 'FunctionExpression'
    if (isCallback && callsMethod(outer, RUNS_IN_PAGE) && inner !== calleeOf(outer)) return true
    inner = outer
  }
  return false
}

const calleeOf = (node: ESTree.Node): ESTree.Node | undefined =>
  node.type === 'CallExpression' ? node.callee : undefined

export const preferEsToolkit = rule({
  about: 'Deduplicating and dropping empty items have es-toolkit names.',
  message: 'Use the es-toolkit helper.',
  visit({ code, flag }) {
    const suggest = (node: ESTree.Node, message: string): void => {
      if (!runsInPage(node)) flag(node, message)
    }
    const uniq = 'Deduplicate with uniq from es-toolkit instead of a round trip through a Set.'
    const compact = 'Use compact from es-toolkit for filter(Boolean); it narrows the type as well.'
    return {
      ArrayExpression(array) {
        const [spread, ...rest] = array.elements
        if (rest.length > 0 || spread?.type !== 'SpreadElement') return
        if (isSetOfList(spread.argument, code)) suggest(array, uniq)
      },
      CallExpression(call) {
        const { callee } = call
        const [argument, ...rest] = call.arguments
        if (callee.type !== 'MemberExpression' || rest.length > 0) return
        switch (propertyOf(callee)) {
          case 'from':
            if (isRuntimeGlobal(code, callee.object, 'Array') && isSetOfList(argument, code))
              suggest(call, uniq)
            break
          case 'filter':
            if (
              isRuntimeGlobal(code, argument, 'Boolean') &&
              !callsMethod(callee.object, MAKES_ITERATOR)
            )
              suggest(call, compact)
        }
      }
    }
  }
})
