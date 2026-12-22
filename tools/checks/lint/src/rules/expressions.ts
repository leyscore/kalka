import { rule, type RuleSet } from '#lint/rule.ts'
import { isNamed } from '#lint/syntax/members.ts'
import type { ESTree } from '@oxlint/plugins'

type FunctionBody = ESTree.FunctionBody | ESTree.Expression

const isConditionalSpread = (property: ESTree.Node): boolean =>
  property.type === 'SpreadElement' && property.argument.type === 'ConditionalExpression'

/** The call that is all a function does, as an expression body or a lone return statement. */
function onlyCall(body: FunctionBody | null): ESTree.CallExpression | undefined {
  if (body?.type === 'CallExpression') return body
  if (body?.type !== 'BlockStatement') return undefined
  const statements = body.body.filter(({ type }) => type !== 'EmptyStatement')
  const [statement] = statements
  if (statements.length !== 1 || statement?.type !== 'ReturnStatement') return undefined
  return statement.argument?.type === 'CallExpression' ? statement.argument : undefined
}

/** The function `name` stands for when it passes its own parameters on and does nothing else. */
function forwardsTo(
  name: string,
  parameters: readonly ESTree.Node[],
  body: FunctionBody | null
): string | undefined {
  const call = onlyCall(body)
  if (call?.callee.type !== 'Identifier' || call.callee.name === name) return undefined
  const forwarded =
    call.arguments.length === parameters.length &&
    parameters.every(
      (parameter, index) =>
        parameter.type === 'Identifier' && isNamed(call.arguments[index], parameter.name)
    )
  return forwarded ? call.callee.name : undefined
}

export const expressionRules: RuleSet = {
  'no-conditional-object-spreads': rule({
    about: 'Objects with several optional parts are built in explicit branches.',
    message: 'Build this object in explicit branches, or in a function named after what it makes.',
    visit: ({ flag }) => ({
      SpreadElement(spread) {
        const { argument, parent } = spread
        if (parent.type !== 'ObjectExpression' || argument.type !== 'ConditionalExpression') return
        const addsSeveral = [argument.consequent, argument.alternate].some(
          (branch) => branch.type === 'ObjectExpression' && branch.properties.length > 1
        )
        if (addsSeveral || parent.properties.filter(isConditionalSpread).length > 1) flag(spread)
      }
    })
  }),

  'no-useless-pass-through-wrappers': rule({
    about: 'A function does more than hand its arguments to another one.',
    message: 'Call the wrapped function directly.',
    visit({ flag }) {
      const check = (
        node: ESTree.Node,
        name: string,
        parameters: readonly ESTree.Node[],
        body: FunctionBody | null
      ): void => {
        const target = forwardsTo(name, parameters, body)
        if (target) flag(node, `'${name}' only calls '${target}': call '${target}' directly.`)
      }
      return {
        FunctionDeclaration(declaration) {
          const { body, id, params } = declaration
          if (id) check(declaration, id.name, params, body)
        },
        VariableDeclarator(declarator) {
          const { id, init } = declarator
          if (id.type !== 'Identifier') return
          if (init?.type === 'ArrowFunctionExpression' || init?.type === 'FunctionExpression')
            check(declarator, id.name, init.params, init.body)
        }
      }
    }
  }),

  'no-function-alias-imports': rule({
    about: 'Imports keep their name instead of gaining an Fn suffix.',
    message: 'Import the namespace, or give the exported function a clearer name.',
    visit: ({ flag }) => ({
      ImportSpecifier(specifier) {
        const { imported, local } = specifier
        if (imported.type !== 'Identifier' || imported.name === local.name) return
        if (local.name.endsWith('Fn')) flag(specifier)
      }
    })
  }),

  'no-inline-prompt-constants': rule({
    about: 'Prompt text lives in Markdown files.',
    message: 'Keep this text in a Markdown file and import it.',
    visit: ({ flag }) => ({
      VariableDeclarator(declarator) {
        const { id, init } = declarator
        if (id.type !== 'Identifier' || init?.type !== 'TemplateLiteral') return
        if (/CONTEXT|PROMPT/.test(id.name)) flag(declarator)
      }
    })
  })
}
