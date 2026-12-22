import { not, under } from '#lint/paths.ts'
import { rule, type RuleSet } from '#lint/rule.ts'
import { isOpaqueRecord } from '#lint/syntax/types.ts'
import { isAssertion, type Assertion } from '#lint/syntax/wrappers.ts'
import type { ESTree } from '@oxlint/plugins'

/** `value as unknown as T`, which turns the type checker off for `value`. */
function erasesFirst({ expression }: Assertion): boolean {
  return isAssertion(expression) && expression.typeAnnotation.type === 'TSUnknownKeyword'
}

/** `Record<string, unknown>` alone, as an array's element, or in a union. */
function admitsOpaqueRecord(type: ESTree.TSType): boolean {
  if (type.type === 'TSUnionType') return type.types.some(admitsOpaqueRecord)
  return isOpaqueRecord(type.type === 'TSArrayType' ? type.elementType : type)
}

function hasUnknownListField(node: object): boolean {
  if (!('type' in node) || node.type !== 'TSPropertySignature' || !('typeAnnotation' in node))
    return false
  const { typeAnnotation: annotation } = node as ESTree.TSPropertySignature
  const type = annotation?.typeAnnotation
  return type?.type === 'TSArrayType' && type.elementType.type === 'TSUnknownKeyword'
}

/** Whether an object type anywhere inside `root` has a field of type `unknown[]`. */
function spellsUnknownList(root: object): boolean {
  if (hasUnknownListField(root)) return true
  return Object.entries(root).some(
    ([key, child]) =>
      key !== 'parent' && typeof child === 'object' && child !== null && spellsUnknownList(child)
  )
}

const everyAssertion = (check: (assertion: Assertion) => void) => ({
  TSAsExpression: check,
  TSTypeAssertion: check
})

export const assertionRules: RuleSet = {
  'no-broad-double-cast': rule({
    about: 'A value is never cast through unknown.',
    message: 'Casting through unknown hides real mismatches; type the value or write a guard.',
    files: not(under('packages/core/src/kiwi/kiwi-schema')),
    visit: ({ flag }) => ({
      TSAsExpression(assertion) {
        if (erasesFirst(assertion)) flag(assertion)
      }
    })
  }),

  'no-unknown-record-double-cast': rule({
    about: 'An object is never cast through unknown into an opaque record.',
    message: 'Read the object through its public type instead of an opaque record.',
    visit: ({ flag }) => ({
      TSAsExpression(assertion) {
        if (erasesFirst(assertion) && isOpaqueRecord(assertion.typeAnnotation)) flag(assertion)
      }
    })
  }),

  'no-broad-unknown-type-assertions': rule({
    about: 'Assertions name a domain type, not an object of unknowns.',
    message: 'Assert a named domain type, or narrow with a type guard.',
    visit: ({ flag }) =>
      everyAssertion((assertion) => {
        const { typeAnnotation } = assertion
        if (admitsOpaqueRecord(typeAnnotation) || spellsUnknownList(typeAnnotation)) flag(assertion)
      })
  }),

  'no-local-json-object-aliases': rule({
    about: 'JsonObject is declared once, in the scene graph primitives.',
    message: 'Import JsonObject from @kalka/scene-graph/primitives.',
    visit: ({ flag }) => ({
      TSTypeAliasDeclaration(alias) {
        if (alias.id.name === 'JsonObject' && isOpaqueRecord(alias.typeAnnotation)) flag(alias)
      }
    })
  }),

  'no-import-type-annotations': rule({
    about: 'Types are imported at the top of the module.',
    message: 'Write a top-level import type; import() is for loading code at run time.',
    visit: ({ flag }) => ({
      TSImportType: (type) => flag(type)
    })
  }),

  'no-ts-suppression-comments': rule({
    about: 'Type errors are fixed, not silenced.',
    message: 'Fix the type or add a typed helper instead of silencing the checker.',
    visit: ({ code, flag }) => ({
      Program() {
        for (const comment of code.getAllComments()) {
          if (/@ts-(?:check|expect-error|ignore|nocheck)\b/.test(comment.value)) flag(comment)
        }
      }
    })
  })
}
