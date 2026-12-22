import { rule } from '#lint/rule.ts'
import { isRuntimeGlobal } from '#lint/syntax/bindings.ts'
import { propertyOf, readsMember, stringValue } from '#lint/syntax/members.ts'
import type { ESTree, SourceCode } from '@oxlint/plugins'

const PLATFORM_CODECS = ['atob', 'btoa']

const namesBase64 = (node: ESTree.Node | undefined): boolean =>
  /^base64(?:url)?$/.test(stringValue(node) ?? '')

function convertsBase64({ arguments: args, callee }: ESTree.CallExpression, code: SourceCode) {
  if (isRuntimeGlobal(code, callee, ...PLATFORM_CODECS)) return true
  if (readsMember(callee, ['globalThis', 'self', 'window'], PLATFORM_CODECS)) return true
  if (readsMember(callee, ['Buffer'], ['from'])) return namesBase64(args[1])
  return propertyOf(callee) === 'toString' && namesBase64(args[0])
}

export const noHandRolledBase64 = rule({
  about: 'Base64 goes through js-base64, the same on every platform.',
  message:
    'Use js-base64: fromUint8Array and toUint8Array for bytes, encode and decode for text, isValid before decoding outside input.',
  visit: ({ code, flag }) => ({
    CallExpression(call) {
      if (convertsBase64(call, code)) flag(call)
    }
  })
})
