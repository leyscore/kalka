import { rule, type RuleSet } from '#lint/rule.ts'
import type { ESTree } from '@oxlint/plugins'

const PRIMITIVE_NAMES: Partial<Record<ESTree.TSType['type'], string>> = {
  TSBooleanKeyword: 'boolean',
  TSNumberKeyword: 'number',
  TSStringKeyword: 'string'
}

/**
 * An object type as `name:primitive` pairs in alphabetical order, the notation `oxlint.json` lists
 * the shared types in. Fields that are not primitives read as `unknown`.
 */
function primitiveFields(members: readonly ESTree.TSSignature[]): string | undefined {
  const fields: string[] = []
  for (const member of members) {
    if (member.type !== 'TSPropertySignature' || member.key.type !== 'Identifier') continue
    const type = member.typeAnnotation?.typeAnnotation.type
    fields.push(`${member.key.name}:${(type && PRIMITIVE_NAMES[type]) ?? 'unknown'}`)
  }
  return fields.length < 2 ? undefined : fields.sort().join(',')
}

type MaybeType = ESTree.TSType | null | undefined
type TextOf = (node: ESTree.Node) => string

/**
 * A type as comparable text: unions and object members are sorted, and parameter names left out,
 * because neither changes what the type accepts.
 */
function typeText(type: MaybeType, textOf: TextOf): string {
  const text = (part: MaybeType): string => typeText(part, textOf)
  if (!type) return 'unknown'
  switch (type.type) {
    case 'TSUnionType':
      return `(${type.types.map(text).sort().join(' | ')})`
    case 'TSArrayType':
      return `${text(type.elementType)}[]`
    case 'TSTypeLiteral':
      return `{ ${fieldTexts(type.members, textOf).join('; ')} }`
    case 'TSTypeReference':
      return `${textOf(type.typeName)}<${(type.typeArguments?.params ?? []).map(text).join(', ')}>`
    case 'TSFunctionType': {
      const parameters = type.params.map((parameter) =>
        text('typeAnnotation' in parameter ? parameter.typeAnnotation?.typeAnnotation : null)
      )
      return `(${parameters.join(', ')}) => ${text(type.returnType.typeAnnotation)}`
    }
    default:
      return textOf(type).replaceAll(/\s+/g, '')
  }
}

function fieldText(member: ESTree.TSSignature, textOf: TextOf): string | undefined {
  if (member.type === 'TSIndexSignature') {
    const key = member.parameters[0]?.typeAnnotation.typeAnnotation
    return `[${typeText(key, textOf)}]: ${typeText(member.typeAnnotation.typeAnnotation, textOf)}`
  }
  if (member.type !== 'TSPropertySignature') return undefined
  const { key, optional, typeAnnotation } = member
  let name: string
  if (key.type === 'Identifier') name = key.name
  else if (key.type === 'Literal') name = String(key.value)
  else return undefined
  return `${name}${optional ? '?' : ''}: ${typeText(typeAnnotation?.typeAnnotation, textOf)}`
}

/** The fields and index signatures among `members`, in alphabetical order. */
function fieldTexts(members: readonly ESTree.TSSignature[], textOf: TextOf): string[] {
  return members.flatMap((member) => fieldText(member, textOf) ?? []).sort()
}

export const typeShapeRules: RuleSet = {
  'no-inline-named-types': rule({
    about: 'An object type that has a shared name is written by that name.',
    message: 'Use the shared type.',
    optionSchema: { type: 'object', additionalProperties: { type: 'string' } },
    visit({ flag, option }) {
      const nameByFields = new Map(
        Object.entries(option ?? {}).map(([name, fields]) => [String(fields), name])
      )
      if (nameByFields.size === 0) return {}
      return {
        TSTypeLiteral(literal) {
          const name = nameByFields.get(primitiveFields(literal.members) ?? '')
          if (name) flag(literal, `This is ${name}: import the type instead of spelling it out.`)
        }
      }
    }
  }),

  'no-duplicate-type-shapes': rule({
    about: 'A file declares each object shape once.',
    message: 'An earlier type in this file has the same members; reuse it.',
    visit({ code, flag }) {
      const seen = new Set<string>()
      const check = (declaration: ESTree.Node, members: readonly ESTree.TSSignature[]): void => {
        const fields = fieldTexts(members, (node) => code.getText(node))
        const shape = fields.join('\n')
        if (fields.length > 1 && seen.has(shape)) flag(declaration)
        seen.add(shape)
      }
      return {
        TSInterfaceDeclaration(declaration) {
          check(declaration, declaration.body.body)
        },
        TSTypeAliasDeclaration(alias) {
          const { typeAnnotation: type } = alias
          if (type.type === 'TSTypeLiteral') check(alias, type.members)
        }
      }
    }
  })
}
