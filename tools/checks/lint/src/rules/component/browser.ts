import { isComponent } from '#lint/paths.ts'
import { rule, type RuleSet } from '#lint/rule.ts'
import { isNamed, readsMember } from '#lint/syntax/members.ts'
import type { ESTree } from '@oxlint/plugins'

const STORAGES = ['localStorage', 'sessionStorage']
const QUERIES = ['querySelector', 'querySelectorAll']

const isStorage = (node: ESTree.Node): boolean =>
  isNamed(node, ...STORAGES) || readsMember(node, ['globalThis', 'window'], STORAGES)

export const browserRules: RuleSet = {
  'no-browser-side-effects-in-vue': rule({
    about: 'Components leave events, storage, and element creation to composables and services.',
    message: 'Leave this to a composable or an app service.',
    files: isComponent,
    visit: ({ flag }) => ({
      CallExpression(call) {
        const { callee } = call
        const listeners = ['addEventListener', 'removeEventListener']
        if (readsMember(callee, ['document', 'window'], listeners))
          flag(call, 'Listen with useEventListener() from VueUse, which stops with the component.')
        else if (readsMember(callee, ['document'], ['createElement']))
          flag(call, 'Render this element from a template, or create it in an app service.')
      },
      MemberExpression(member) {
        if (isStorage(member.object))
          flag(member, 'Store this with the VueUse storage helpers or an app service.')
      }
    })
  }),

  'no-document-query-selector-in-vue': rule({
    about: 'Components reach elements through template refs.',
    message: 'Use a template ref, the API of the component, or a composable to reach this element.',
    files: isComponent,
    visit: ({ flag }) => ({
      CallExpression(call) {
        if (readsMember(call.callee, ['document'], QUERIES)) flag(call)
      }
    })
  })
}
