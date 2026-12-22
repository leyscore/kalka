import type { ESTree } from '@oxlint/plugins'

type MaybeType = ESTree.TSType | null | undefined

/** The type arguments of a reference to `name`, or nothing when `type` is something else. */
export function argumentsOf(type: MaybeType, name: string): ESTree.TSType[] | undefined {
  if (type?.type !== 'TSTypeReference') return undefined
  const { typeName, typeArguments } = type
  if (typeName.type !== 'Identifier' || typeName.name !== name) return undefined
  return typeArguments?.params ?? []
}

/** `Record<string, unknown>`, the type that says nothing about an object. */
export function isOpaqueRecord(type: MaybeType): boolean {
  const [key, value] = argumentsOf(type, 'Record') ?? []
  return key?.type === 'TSStringKeyword' && value?.type === 'TSUnknownKeyword'
}
