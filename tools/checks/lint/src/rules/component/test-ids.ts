import {
  binds,
  callsIn,
  componentOf,
  elementsIn,
  isNativeElement,
  sets,
  templateRule,
  writtenValue
} from '#lint/component.ts'
import { files, isComponent, not, under } from '#lint/paths.ts'
import { rule, type RuleSet } from '#lint/rule.ts'
import { propertyOf } from '#lint/syntax/members.ts'
import type { ESTree } from '@oxlint/plugins'
import { NodeTypes } from '@vue/compiler-core'

const KEBAB_CASE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/** Ids the shared helpers generate from a tool, a variable type, or a permission option. */
const GENERATED_ID =
  /^(?:(?:mobile-)?toolbar-(?:flyout|tool)-|acp-permission-option-|variables-add-(?:boolean|float|string)$)/

/** The literal parts of a selector passed as a string or as a template. */
function literalParts(node: ESTree.Node | undefined): string[] {
  if (node?.type === 'TemplateLiteral') return node.quasis.map(({ value }) => value.raw)
  return node?.type === 'Literal' && typeof node.value === 'string' ? [node.value] : []
}

export const testIDRules: RuleSet = {
  'no-raw-test-id-string-props': rule({
    about: 'Test ids are attributes, not component props.',
    message: 'Let callers set data-test-id, or derive inner ids from the state of the component.',
    files: isComponent,
    visit: ({ flag }) => ({
      TSPropertySignature(property) {
        if (property.key.type !== 'Identifier') return
        if (/^testId$|TestId$/.test(property.key.name)) flag(property)
      }
    })
  }),

  // A component takes `:data-test-id` as an attribute and forwards it to the right element, where
  // the directive would mark its root.
  'no-dynamic-data-test-id-in-vue': templateRule({
    about: 'Dynamic test ids on HTML elements use v-test-id.',
    message: 'Write v-test-id on an HTML element instead of :data-test-id.',
    complaint: (template) =>
      elementsIn(template).some(
        (element) =>
          isNativeElement(element) && element.props.some((prop) => binds(prop, 'data-test-id'))
      )
  }),

  'no-test-id-helper-bind-in-vue': templateRule({
    about: 'The test id helper is applied by v-test-id.',
    message: 'Write v-test-id instead of binding testId(...).',
    complaint: (template) =>
      elementsIn(template).some(({ props }) =>
        props.some(
          (prop) =>
            prop.type === NodeTypes.DIRECTIVE &&
            prop.name === 'bind' &&
            !prop.arg &&
            callsIn(prop.exp).some((name) => name === 'testId' || name === 'testIdAttr')
        )
      )
  }),

  'no-invalid-test-id-attributes': templateRule({
    about: 'Test ids are kebab-case values of data-test-id.',
    message: 'Name the attribute data-test-id.',
    complaint(template) {
      for (const { props } of elementsIn(template)) {
        for (const prop of props) {
          if (sets(prop, 'data-testid') || sets(prop, 'test-id')) return true
          const id = writtenValue(prop, 'data-test-id')
          if (id !== undefined && !KEBAB_CASE.test(id))
            return `Write the test id "${id}" in kebab-case.`
        }
      }
      return undefined
    }
  }),

  'no-raw-test-id-selectors-in-tests': rule({
    about: 'Tests find elements by test id through getByTestId().',
    message: 'Use getByTestId() instead of a [data-test-id] selector.',
    files: under('tests'),
    visit: ({ flag }) => ({
      CallExpression(call) {
        if (propertyOf(call.callee) !== 'locator') return
        if (literalParts(call.arguments[0]).some((part) => part.includes('[data-test-id')))
          flag(call)
      }
    })
  }),

  'no-generated-test-id-literals': rule({
    about: 'Generated test ids are written by their helpers only.',
    message: 'Get this test id from the shared helper that generates it.',
    files: (path) =>
      under('src', 'tests')(path) &&
      not(files('packages/vue/src/testing/test-id.ts', 'tests/helpers/test-ids.ts'))(path),
    visit(file) {
      const { flag, path } = file
      return {
        Program(program) {
          const template = isComponent(path) ? componentOf(file).template?.ast : undefined
          const isWritten =
            template &&
            elementsIn(template).some(({ props }) =>
              props.some((prop) => GENERATED_ID.test(writtenValue(prop, 'data-test-id') ?? ''))
            )
          if (isWritten) flag(program)
        },
        Literal(literal) {
          if (typeof literal.value === 'string' && GENERATED_ID.test(literal.value)) flag(literal)
        },
        TemplateElement(element) {
          if (GENERATED_ID.test(element.value.raw)) flag(element)
        }
      }
    }
  })
}
